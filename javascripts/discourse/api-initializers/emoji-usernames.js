import { apiInitializer } from "discourse/lib/api";
import { emojiSearch } from "pretty-text/emoji";

// Matches :emoji_name: — lowercase letters, digits, underscores, plus, hyphen
const EMOJI_RE = /:([a-z0-9_+\-]+):/g;

export default apiInitializer("1.0", (api) => {
  const siteSettings = api.container.lookup("service:site-settings");
  const emojiSet = siteSettings?.emoji_set || "twitter";

  // ── Emoji rendering in displayed name elements ──────────────────────────

  function makeEmojiImg(name) {
    const img = document.createElement("img");
    img.src = `/images/emoji/${emojiSet}/${name}.png`;
    img.className = "emoji";
    img.title = `:${name}:`;
    img.alt = `:${name}:`;
    img.loading = "lazy";
    img.width = 20;
    img.height = 20;
    img.addEventListener("error", () => {
      img.style.display = "none";
    });
    return img;
  }

  // Replace :emoji: patterns in a single text node, in-place.
  function processTextNode(textNode) {
    const text = textNode.nodeValue;
    EMOJI_RE.lastIndex = 0;
    if (!EMOJI_RE.test(text)) return;
    EMOJI_RE.lastIndex = 0;

    const frag = document.createDocumentFragment();
    let lastIndex = 0;
    let match;

    while ((match = EMOJI_RE.exec(text)) !== null) {
      if (match.index > lastIndex) {
        frag.appendChild(document.createTextNode(text.slice(lastIndex, match.index)));
      }
      frag.appendChild(makeEmojiImg(match[1].toLowerCase()));
      lastIndex = match.index + match[0].length;
    }

    if (lastIndex < text.length) {
      frag.appendChild(document.createTextNode(text.slice(lastIndex)));
    }

    textNode.parentNode.replaceChild(frag, textNode);
  }

  // Walk all text nodes inside an element and replace emoji patterns.
  function processElement(el) {
    if (el.dataset.emojiDone === "1") return;

    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT, {
      acceptNode(node) {
        // Don't reprocess text nodes we already turned into images
        if (node.parentElement?.classList.contains("emoji-name-fragment")) {
          return NodeFilter.FILTER_REJECT;
        }
        return NodeFilter.FILTER_ACCEPT;
      },
    });

    const textNodes = [];
    let node;
    while ((node = walker.nextNode())) textNodes.push(node);
    for (const tn of textNodes) processTextNode(tn);

    el.dataset.emojiDone = "1";
  }

  // Selectors that render the user's display name (not the @username handle).
  // Discourse shows the "name" field in these spots:
  //   - Post header:    .names .full-name  (span containing an <a>)
  //   - User card:      .user-card-name or .names h1.username (Discourse varies by version)
  //   - Profile header: .user-profile-names .full-name  /  .user-profile-names h1
  const NAME_SELECTORS = [
    ".names .full-name",
    ".names h1.username",
    ".user-card-name",
    ".user-profile-names .full-name",
    ".user-profile-names h1",
  ].join(", ");

  function processAll() {
    document.querySelectorAll(NAME_SELECTORS).forEach(processElement);
  }

  api.onPageChange(processAll);

  // MutationObserver catches dynamically added elements (user cards, etc.).
  // Disconnect before our own DOM changes to avoid feedback loops.
  let debounceTimer;
  const observer = new MutationObserver(() => {
    clearTimeout(debounceTimer);
    debounceTimer = setTimeout(() => {
      observer.disconnect();
      processAll();
      observer.observe(document.body, { childList: true, subtree: true });
    }, 80);
  });
  observer.observe(document.body, { childList: true, subtree: true });

  // ── Emoji picker for the display name input ──────────────────────────────

  // Fallback emoji list fetched from Discourse's /emojis.json endpoint.
  let fallbackNames = null;

  async function searchEmoji(query) {
    // Primary: use Discourse's bundled emojiSearch
    try {
      const results = emojiSearch(query, { maxResults: 12 });
      if (Array.isArray(results) && results.length > 0) return results;
      // Empty results for a non-empty query is fine; return them
      if (query) return results;
    } catch {
      // emojiSearch unavailable — fall through to fetch
    }

    // Fallback: fetch emoji names from the Discourse API once and cache them
    if (!fallbackNames) {
      try {
        const resp = await fetch("/emojis.json");
        const data = await resp.json();
        // The response is either { name: {}, ... } or { group: [{name,url},...], ... }
        if (Array.isArray(Object.values(data)[0])) {
          // Grouped format: { "People": [{name, url}, ...], ... }
          fallbackNames = Object.values(data)
            .flat()
            .map((e) => e.name)
            .sort();
        } else {
          // Flat format: { "smile": {}, "thinking": {}, ... }
          fallbackNames = Object.keys(data).sort();
        }
      } catch {
        fallbackNames = [];
      }
    }

    if (!query) return fallbackNames.slice(0, 12);
    return fallbackNames.filter((n) => n.includes(query)).slice(0, 12);
  }

  function setupPicker(input) {
    if (input._emojiPickerSetup) return;
    input._emojiPickerSetup = true;

    // Dropdown list, inserted into DOM after the input
    const list = document.createElement("ul");
    list.className = "emoji-username-picker";
    list.hidden = true;
    list.setAttribute("role", "listbox");
    input.insertAdjacentElement("afterend", list);

    let activeQuery = null;
    let selectedIdx = -1;

    function positionList() {
      const rect = input.getBoundingClientRect();
      Object.assign(list.style, {
        position: "fixed",
        left: `${rect.left}px`,
        top: `${rect.bottom + 4}px`,
        minWidth: `${rect.width}px`,
      });
    }

    function focusItem(idx) {
      const items = list.querySelectorAll("li");
      items.forEach((li, i) => {
        li.classList.toggle("focused", i === idx);
        if (i === idx) li.scrollIntoView({ block: "nearest" });
      });
      selectedIdx = idx;
    }

    function selectEmoji(name) {
      const val = input.value;
      const lastColon = val.lastIndexOf(":");
      input.value = val.slice(0, lastColon) + `:${name}: `;
      list.hidden = true;
      activeQuery = null;
      selectedIdx = -1;
      // Trigger Ember's two-way binding
      input.dispatchEvent(new Event("input", { bubbles: true }));
      input.focus();
    }

    async function updateList() {
      const val = input.value;
      const m = val.match(/:([a-z0-9_+\-]*)$/i);
      if (!m) {
        list.hidden = true;
        activeQuery = null;
        selectedIdx = -1;
        return;
      }

      const query = m[1].toLowerCase();
      if (query === activeQuery) return;
      activeQuery = query;
      selectedIdx = -1;

      const results = await searchEmoji(query);
      // Guard: query may have changed while we were awaiting
      if (query !== activeQuery) return;

      if (!results.length) {
        list.hidden = true;
        return;
      }

      list.innerHTML = results
        .map(
          (name) =>
            `<li role="option" data-name="${name}">` +
            `<img src="/images/emoji/${emojiSet}/${name}.png" width="18" height="18" loading="lazy" alt="">` +
            ` <span>:${name}:</span>` +
            `</li>`
        )
        .join("");

      positionList();
      list.hidden = false;
    }

    input.addEventListener("input", updateList);

    input.addEventListener("keydown", (e) => {
      if (list.hidden) return;
      const items = list.querySelectorAll("li");

      if (e.key === "ArrowDown") {
        e.preventDefault();
        focusItem(Math.min(selectedIdx + 1, items.length - 1));
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        focusItem(Math.max(selectedIdx - 1, 0));
      } else if (e.key === "Enter" && selectedIdx >= 0) {
        e.preventDefault();
        const li = items[selectedIdx];
        if (li) selectEmoji(li.dataset.name);
      } else if (e.key === "Escape") {
        list.hidden = true;
        activeQuery = null;
        selectedIdx = -1;
      }
    });

    list.addEventListener("mousedown", (e) => {
      const li = e.target.closest("li[data-name]");
      if (!li) return;
      e.preventDefault(); // prevent input blur before we can select
      selectEmoji(li.dataset.name);
    });

    input.addEventListener("blur", () => {
      // Small delay so mousedown on a list item fires before we hide it
      setTimeout(() => {
        list.hidden = true;
        selectedIdx = -1;
      }, 150);
    });
  }

  function maybeSetupPicker() {
    // Discourse user preferences: the full-name / "Name" field
    const nameInput =
      document.querySelector('input[name="name"]') ||
      document.querySelector("#user-name");
    if (nameInput) setupPicker(nameInput);
  }

  // Delay slightly so Ember has finished rendering the preferences form
  api.onPageChange(() => setTimeout(maybeSetupPicker, 400));
});
