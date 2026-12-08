export function htmlToText(value: string): string {
  const document = new DOMParser().parseFromString(value, "text/html");
  return document.body.textContent ?? "";
}

export function sanitizeHtml(value: string): string {
  const document = new DOMParser().parseFromString(value, "text/html");
  const allowed = new Set(["P", "BR", "A", "SPAN", "IMG", "STRONG", "EM", "BLOCKQUOTE", "CODE", "UL", "OL", "LI", "DEL"]);
  const walk = (parent: Element) => {
    for (const child of [...parent.children]) {
      if (!allowed.has(child.tagName)) {
        child.replaceWith(document.createTextNode(child.textContent ?? ""));
        continue;
      }
      const href = child.getAttribute("href");
      const source = child.getAttribute("src");
      const alt = child.getAttribute("alt") ?? "";
      for (const attribute of [...child.attributes]) child.removeAttribute(attribute.name);
      if (child.tagName === "A" && href) {
        try {
          const url = new URL(href, window.location.origin);
          if (["http:", "https:", "mailto:"].includes(url.protocol)) {
            child.setAttribute("href", url.toString());
            child.setAttribute("rel", "noopener noreferrer");
            child.setAttribute("target", "_blank");
          }
        } catch {
          // Keep the anchor text, without an unsafe href.
        }
      }
      if (child.tagName === "IMG") {
        try {
          const url = new URL(source ?? "", window.location.origin);
          if (!["http:", "https:"].includes(url.protocol)) throw new Error("unsafe image");
          child.setAttribute("src", url.toString());
          child.setAttribute("alt", alt);
          child.setAttribute("loading", "lazy");
          child.setAttribute("class", "inline-emoji");
        } catch {
          child.replaceWith(document.createTextNode(alt));
          continue;
        }
      }
      walk(child);
    }
  };
  walk(document.body);
  return document.body.innerHTML;
}

export function formatDate(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat("ja-JP", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(date);
}

export function mergeById<T extends { id: string }>(current: T[], incoming: T[]): T[] {
  const byId = new Map(current.map((item) => [item.id, item]));
  for (const item of incoming) byId.set(item.id, item);
  return [...byId.values()];
}
