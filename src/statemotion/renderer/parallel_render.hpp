// StateMotion host-independent CPU fallback scheduler. Deliberately additive:
// the Adobe SDK entry point must opt in after verifying host source lifetime.
#ifndef STATEMOTION_PARALLEL_RENDER_HPP
#define STATEMOTION_PARALLEL_RENDER_HPP

#include "transform_render.h"
#include <algorithm>
#include <atomic>
#include <cmath>
#include <cstddef>
#include <exception>
#include <limits>
#include <stdexcept>
#include <system_error>
#include <cstdint>
#include <thread>
#include <vector>

namespace statemotion {
namespace cpu {

enum class Execution {
    Empty, SerialSampler, SerialGlow, SerialSmall, SerialBudget, Parallel
};

struct RenderOptions {
    // Explicit source contract: all callbacks may run concurrently, are
    // read-only for the frame lifetime, and cannot use host pixel access APIs
    // restricted to the callback thread. Default: always serial.
    bool samplerThreadSafe = false;
    // Zero uses hardware concurrency, capped by the shared worker budget.
    unsigned maxWorkers = 0;
    std::size_t minPixelsPerWorker = 256 * 1024;
};

struct RenderReceipt {
    Execution execution = Execution::Empty;
    unsigned workers = 0; // caller included; threads actually acquired/launched
};

namespace detail {

// Reserve at most seven background workers across plugin instances in the
// process. Adobe can already render multiple frames/effects concurrently.
inline unsigned backgroundLimit() noexcept {
    const unsigned count = std::thread::hardware_concurrency();
    return count <= 1 ? 0 : std::min(7u, count - 1);
}
inline std::atomic<unsigned>& activeBackgroundWorkers() noexcept {
    static std::atomic<unsigned> workers{0};
    return workers;
}

class WorkerBudget {
public:
    explicit WorkerBudget(unsigned requested) noexcept {
        auto& active = activeBackgroundWorkers();
        const auto limit = backgroundLimit();
        auto old = active.load(std::memory_order_relaxed);
        do {
            if (old >= limit || requested == 0) return;
            held_ = std::min(requested, limit - old);
        } while (!active.compare_exchange_weak(old, old + held_,
                     std::memory_order_acquire, std::memory_order_relaxed));
    }
    WorkerBudget(const WorkerBudget&) = delete;
    WorkerBudget& operator=(const WorkerBudget&) = delete;
    ~WorkerBudget() { activeBackgroundWorkers().fetch_sub(held_, std::memory_order_release); }
    unsigned count() const noexcept { return held_; }
private:
    unsigned held_ = 0;
};

} // namespace detail

// Uses the same renderer and immutable CpuRenderPlan as the software path.
// Glow convolution is intentionally not striped: it needs complete alpha
// neighbourhoods and output extent, so striping it would introduce seams.
//
// Exceptions propagate only after all background threads have joined.
// A resource failure creating a worker does not retry already-rendered stripes;
// the caller drains the remaining rows. This function does not silently
// convert errors in the sampler into a successful frame.
inline RenderReceipt renderParallel(const CpuRenderPlan& p, Sampler sampler,
        void* user, int width, int height, Pixel* output, std::size_t capacity,
        const RenderOptions& options = {}, bool accumulate = false) {
    if (width <= 0 || height <= 0) return {};
    // Existing serial renderer indexes some buffers using int. Reject larger
    // frames rather than forwarding dimensions that could overflow.
    if (width > std::numeric_limits<int>::max() / height)
        throw std::length_error("StateMotion CPU pixel count too large");
    const auto pixels = static_cast<std::size_t>(width) * height;
    if (!output || capacity < pixels)
        throw std::invalid_argument("StateMotion CPU output buffer too small");
    if (p.srcW <= 0 || p.srcH <= 0 || p.fullyTransparent) {
        if(!accumulate)std::fill(output,output+pixels,Pixel{});
        return {Execution::SerialSmall, 1};
    }
    if (accumulate && p.hasGlow) throw std::invalid_argument("StateMotion glow needs separate scratch");
    if (!sampler) throw std::invalid_argument("StateMotion CPU sampler is null");
    const auto serial = [&](Execution reason) {
        if (!renderRows(p, sampler, user, width, height, 0, height, output, accumulate))
            throw std::invalid_argument("StateMotion CPU frame rejected");
        return RenderReceipt{reason, 1};
    };
    if (!options.samplerThreadSafe) return serial(Execution::SerialSampler);
    if (p.hasGlow) return serial(Execution::SerialGlow);
    const unsigned requested = options.maxWorkers == 0
        ? std::max(1u, std::thread::hardware_concurrency())
        : options.maxWorkers;
    const auto minPixels = std::max<std::size_t>(1, options.minPixelsPerWorker);
    // Cheap transparent fill rarely benefits from thread startup.
    if (height <= 1 ||
        requested <= 1 || pixels / minPixels < 2)
        return serial(Execution::SerialSmall);
    const unsigned workerTarget = static_cast<unsigned>(std::min({
        static_cast<std::size_t>(height), static_cast<std::size_t>(requested),
        pixels / minPixels, static_cast<std::size_t>(1u + detail::backgroundLimit())}));
    if (workerTarget <= 1) return serial(Execution::SerialBudget);
    detail::WorkerBudget budget(workerTarget - 1);
    if (budget.count() == 0) return serial(Execution::SerialBudget);
    const unsigned participants = budget.count() + 1;
    // Small batches of contiguous rows balance expensive shadows/crops while
    // preserving cache-local writes. Each batch belongs to exactly one worker.
    // Compute using 64-bit integers to avoid overflow on pathological heights.
    const int stripeRows = static_cast<int>(std::max<std::uint64_t>(
        1u, (static_cast<std::uint64_t>(height) + participants * 4u - 1u) /
                (participants * 4u)));
    std::atomic<std::uint64_t> next{0};
    std::atomic<bool> failed{false};
    std::exception_ptr error;
    // Only the thread winning the first-failure CAS writes the exception.
    const auto run = [&]() noexcept {
        try {
            while (!failed.load(std::memory_order_acquire)) {
                const auto begin = next.fetch_add(stripeRows, std::memory_order_relaxed);
                if (begin >= static_cast<std::uint64_t>(height)) break;
                const int end = static_cast<int>(std::min(
                    begin + static_cast<std::uint64_t>(stripeRows),
                    static_cast<std::uint64_t>(height)));
                // Absolute coordinates are identical to the serial path:
                // no offsetting/reassociating geometry at stripe boundaries.
                const int firstRow=static_cast<int>(begin);
                if (!renderRows(p,sampler,user,width,height,firstRow,end-firstRow,output,accumulate))
                    throw std::invalid_argument("StateMotion CPU row range rejected");
            }
        } catch (...) {
            bool expected = false;
            if (failed.compare_exchange_strong(expected, true, std::memory_order_acq_rel))
                error = std::current_exception();
        }
    };
    std::vector<std::thread> threads;
    // Reserve before launching so vector allocation failure can't unwind a
    // vector containing a joinable thread. Fall back to the untouched output.
    try {
        threads.reserve(budget.count());
    } catch (...) {
        return serial(Execution::SerialBudget);
    }
    for (unsigned i = 0; i < budget.count(); ++i) {
        try {
            threads.emplace_back(run);
        } catch (const std::system_error&) {
            // Already-running workers plus caller will finish unclaimed rows.
            break;
        } catch (...) {
            // Also e.g. an OS/thread-wrapper allocation failure.
            break;
        }
    }
    run();
    for (auto& thread : threads) thread.join();
    if (error) std::rethrow_exception(error);
    const auto used = static_cast<unsigned>(threads.size()) + 1;
    return {used > 1 ? Execution::Parallel : Execution::SerialBudget, used};
}

} // namespace cpu
} // namespace statemotion
#endif
