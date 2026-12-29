// StateMotion Preset Panel — small DOM helper utilities (no framework).

export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attrs: Record<string, string> = {},
  children: (Node | string)[] = [],
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') node.className = v;
    else if (k === 'text') node.textContent = v;
    else if (k.startsWith('aria-') || k === 'role' || k === 'title') node.setAttribute(k, v);
    else node.setAttribute(k, v);
  }
  for (const c of children) node.append(c as Node | string);
  return node;
}

export function clear(node: HTMLElement): void {
  while (node.firstChild) node.removeChild(node.firstChild);
}

export function showState(container: HTMLElement, icon: string, title: string, detail: string): void {
  clear(container);
  const wrap = el('div', { class: 'state-panel' }, [
    el('div', { class: 'state-icon', 'aria-hidden': 'true', text: icon }),
    el('h2', { class: 'state-title', text: title }),
    el('p', { class: 'state-detail', text: detail }),
  ]);
  container.append(wrap);
}

export function svgFromString(markup: string): SVGElement {
  const container=document.createElement('div');
  container.innerHTML=markup;
  const svg=container.querySelector('svg');
  if(!svg)throw new Error('Invalid generated SVG');
  return svg;
}

export function accordion(title: string, content: HTMLElement[], isOpen = false, onToggle?: (open:boolean)=>void): HTMLElement {
  const acc = el('div', { class: `sm-accordion ${isOpen ? 'open' : ''}` });
  const icon = el('span', { class: 'sm-accordion-icon', 'aria-hidden':'true', text: '▸' });
  const header = el('button', { type:'button', class: 'sm-accordion-header', 'aria-expanded':String(isOpen) }, [icon, el('span', { text: title })]);
  const body = el('div', { class: 'sm-accordion-content' }, content);
  
  header.addEventListener('click', () => {
    const isCurrentlyOpen = acc.classList.contains('open');
    header.setAttribute('aria-expanded',String(!isCurrentlyOpen));
    if (isCurrentlyOpen) {
      acc.classList.remove('open');
    } else {
      acc.classList.add('open');
    }
    onToggle?.(!isCurrentlyOpen);
  });

  acc.append(header, body);
  return acc;
}
