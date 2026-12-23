// Tiny DOM construction helper shared by UI screens.

export function appendChildren(el, children) {
  for (const child of children) {
    if (child === null || child === undefined || child === false) continue;
    if (Array.isArray(child)) {
      appendChildren(el, child);
    } else if (child instanceof Node) {
      el.appendChild(child);
    } else {
      el.appendChild(document.createTextNode(String(child)));
    }
  }
}

export function h(tag, attrs = null, ...children) {
  const el = document.createElement(tag);
  if (attrs) {
    for (const key of Object.keys(attrs)) {
      const value = attrs[key];
      if (value === null || value === undefined || value === false) continue;
      if (key === 'class' || key === 'className') {
        el.className = value;
      } else if (key === 'dataset') {
        for (const dataKey of Object.keys(value)) {
          if (value[dataKey] === null || value[dataKey] === undefined) continue;
          el.dataset[dataKey] = String(value[dataKey]);
        }
      } else if (key === 'style' && typeof value === 'object') {
        for (const styleKey of Object.keys(value)) {
          el.style[styleKey] = value[styleKey];
        }
      } else if (key.startsWith('on') && typeof value === 'function') {
        el.addEventListener(key.slice(2).toLowerCase(), value);
      } else if (key === 'testId' || key === 'data-testid') {
        el.setAttribute('data-testid', String(value));
      } else if (key === 'disabled' || key === 'inert' || key === 'hidden' || key === 'checked' || key === 'selected') {
        if (value) el.setAttribute(key, '');
        else el.removeAttribute(key);
      } else if (key === 'value') {
        if ('value' in el) el.value = String(value);
        el.setAttribute('value', String(value));
      } else if (value === true) {
        el.setAttribute(key, '');
      } else {
        el.setAttribute(key, String(value));
      }
    }
  }
  appendChildren(el, children);
  return el;
}

export function clear(el) {
  while (el.firstChild) el.removeChild(el.firstChild);
  return el;
}

export function setText(el, text) {
  el.textContent = String(text);
  return el;
}
