// Use the same offline packaging method as Adobe's "uxp plugin package".
// Premiere runtime validation still requires a connected host.
const PackageCommand = require('@adobe/uxp-devtools-core/src/core/client/plugin/actions/PluginPackageCommand');
const [manifest, packageDir] = process.argv.slice(2);
async function main() {
  const packager = new PackageCommand(null, { manifest, packageDir, apps: ['premierepro'] });
  const results = await packager.package();
  if (results.length !== 1 || !results[0].success || results[0].host !== 'premierepro') {
    throw results[0]?.error || Error('Expected a single Premiere CCX');
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
