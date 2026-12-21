// Penyimpanan draf formulir secara lokal agar ketikan pulih setelah refresh.
import { auth } from "./firebase.js";
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/13.3.0/firebase-auth.js";

const PREFIX = "absensi:draf-lokal:v1:";
const restored = new WeakSet();
let activeUser = auth.currentUser?.uid || "guest";
let ready = false;

function halamanKey() {
  return location.pathname.replace(/\/+$/, "") || "/";
}
function storageKey() {
  return PREFIX + encodeURIComponent(activeUser) + ":" + encodeURIComponent(halamanKey());
}
function layakDisimpan(el) {
  if (!(el instanceof HTMLElement) || el.matches("[data-no-local-draft]")) return false;
  if (el.isContentEditable) return true;
  if (!(el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement)) return false;
  if (el.disabled || el.readOnly) return false;
  if (el instanceof HTMLInputElement && ["password","file","hidden","submit","button","reset","image"].includes(el.type)) return false;
  if (el.autocomplete === "current-password" || el.autocomplete === "new-password" || el.autocomplete === "one-time-code") return false;
  if (el.closest("[data-no-local-draft], [data-sensitive-form]")) return false;
  return true;
}
function identitas(el) {
  if (el.dataset.localDraftKey) return "custom:" + el.dataset.localDraftKey;
  if (el.id) return "id:" + el.id;
  const form = el.closest("form");
  const scope = form ? "form:" + ([...document.forms].indexOf(form)) : "page";
  const fields = [...(form || document).querySelectorAll("input,textarea,select,[contenteditable=true]")].filter(layakDisimpan);
  const index = fields.indexOf(el);
  const name = el.getAttribute("name");
  if (name) {
    const same = fields.filter(x => x.getAttribute("name") === name);
    return scope + ":name:" + name + (same.length > 1 ? ":" + same.indexOf(el) : "");
  }
  return scope + ":field:" + index;
}
function ambilNilai(el) {
  if (el instanceof HTMLInputElement && el.type === "checkbox") return { kind:"checked", value:el.checked };
  if (el instanceof HTMLInputElement && el.type === "radio") return { kind:"checked", value:el.checked };
  if (el.isContentEditable) return { kind:"text", value:el.innerHTML };
  return { kind:"value", value:el.value };
}
function baca() {
  try { return JSON.parse(localStorage.getItem(storageKey()) || "{}"); }
  catch { return {}; }
}
function simpan(el) {
  if (!ready || !layakDisimpan(el)) return;
  try {
    const data = baca();
    data[identitas(el)] = ambilNilai(el);
    localStorage.setItem(storageKey(), JSON.stringify(data));
  } catch (error) {
    console.warn("Draf lokal tidak dapat disimpan:", error);
  }
}
function pulihkan(root = document) {
  const fields = [];
  if (root instanceof Element && root.matches("input,textarea,select,[contenteditable=true]")) fields.push(root);
  if (root.querySelectorAll) fields.push(...root.querySelectorAll("input,textarea,select,[contenteditable=true]"));
  const data = baca();
  fields.forEach(el => {
    if (restored.has(el) || !layakDisimpan(el)) return;
    restored.add(el);
    const item = data[identitas(el)];
    if (!item) return;
    if (item.kind === "checked" && (el.type === "checkbox" || el.type === "radio")) {
      if (el.type === "radio" && item.value && el.value !== data[identitas(el)]?.radioValue && el.name) {
        const group = [...document.querySelectorAll('input[type="radio"]')].filter(x => x.name === el.name);
        const selected = group.find(x => data[identitas(x)]?.value === true);
        if (selected) selected.checked = selected === el;
      } else el.checked = Boolean(item.value);
    } else if (item.kind === "text" && el.isContentEditable) el.innerHTML = item.value;
    else if (item.kind === "value" && "value" in el) {
      if (el instanceof HTMLSelectElement && ![...el.options].some(o => o.value === item.value)) return;
      el.value = item.value;
    }
  });
}
document.addEventListener("input", event => simpan(event.target), true);
document.addEventListener("change", event => simpan(event.target), true);
document.addEventListener("reset", event => {
  const form = event.target;
  setTimeout(() => {
    if (!(form instanceof HTMLFormElement)) return;
    const data = baca();
    [...form.querySelectorAll("input,textarea,select,[contenteditable=true]")].forEach(el => delete data[identitas(el)]);
    try { localStorage.setItem(storageKey(), JSON.stringify(data)); } catch {}
  }, 0);
}, true);

function mulai() {
  ready = true;
  pulihkan();
  const observer = new MutationObserver(records => {
    records.forEach(record => record.addedNodes.forEach(node => {
      if (node instanceof Element) pulihkan(node);
    }));
  });
  observer.observe(document.documentElement, { childList:true, subtree:true });
}
onAuthStateChanged(auth, user => {
  activeUser = user?.uid || "guest";
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", mulai, { once:true });
  else mulai();
});
