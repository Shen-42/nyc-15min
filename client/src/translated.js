// Lets the page be translated, by Chrome's Google Translate for one. It swaps
// each piece of text for a <font> with the translation, but React keeps the old
// text: it would crash when taking that out, and a new score put in it wouldn't
// show. So here the <font> stands in for its text until that text changes.
export function allowTranslation(root) {
  const fonts = new WeakMap(); // text -> the <font> in its place

  function follow(changes) {
    for (const { type, target, removedNodes, addedNodes, previousSibling, nextSibling } of changes) {
      if (type === "characterData") {
        // New text from React. The translator sees it arrive, and translates it.
        fonts.get(target)?.replaceWith(target);
        continue;
      }
      const font = [...addedNodes, previousSibling, nextSibling].find((node) => node?.nodeName === "FONT");
      for (const node of removedNodes) {
        if (!font || node.nodeType !== Node.TEXT_NODE) continue;
        fonts.set(node, font);
        observer.observe(node, { characterData: true }); // it's no longer under root
      }
    }
  }
  const observer = new MutationObserver(follow);
  observer.observe(root, { childList: true, characterData: true, subtree: true });

  // What stands in parent for a node that React expects there.
  function inPage(node, parent) {
    if (!node || node.parentNode === parent) return node;
    follow(observer.takeRecords());
    const font = fonts.get(node);
    return font?.parentNode === parent ? font : node;
  }

  const { removeChild, insertBefore } = Node.prototype;
  Node.prototype.removeChild = function (node) {
    return removeChild.call(this, inPage(node, this));
  };
  Node.prototype.insertBefore = function (node, next) {
    return insertBefore.call(this, node, inPage(next, this));
  };
}
