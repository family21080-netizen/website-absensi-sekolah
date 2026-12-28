// Penyimpanan draf formulir lokal per akun/halaman, dengan kedaluwarsa dan pemulihan non-destruktif.
import { auth } from "./firebase.js";
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/13.3.0/firebase-auth.js";

const PREFIX = "absensi:draf-lokal:v2:";
const MASA_BERLAKU = 7 * 24 * 60 * 60 * 1000;
let activeUser = auth.currentUser?.uid || "guest";
let ready = false;
let started = false;
let observer = null;
let restored = new WeakSet();

function storageKey() {
  return PREFIX + encodeURIComponent(activeUser) + ":" + encodeURIComponent(location.pathname);
}
function layakDisimpan(el) {
  if (!(el instanceof HTMLElement) || el.matches("[data-no-local-draft]")) return false;
  if (el.isContentEditable) return true;
  if (!(el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement)) return false;
  if (el.disabled || el.readOnly) return false;
  if (el instanceof HTMLInputElement && ["password","file","hidden","submit","button","reset","image"].includes(el.type)) return false;
  if (["current-password","new-password","one-time-code"].includes(el.autocomplete)) return false;
  if (el.closest("[data-no-local-draft], [data-sensitive-form]")) return false;
  return true;
}
function identitas(el) {
  if (el instanceof HTMLInputElement && el.type === "radio" && el.name) {
    const form = el.closest("form");
    return "radio:" + (form ? [...document.forms].indexOf(form) : "page") + ":" + el.name;
  }
  if (el.dataset.localDraftKey) return "custom:" + el.dataset.localDraftKey;
  if (el.id) return "id:" + el.id;
  const form = el.closest("form");
  const scope = form ? "form:" + [...document.forms].indexOf(form) : "page";
  const fields = [...(form || document).querySelectorAll("input,textarea,select,[contenteditable=true]")].filter(layakDisimpan);
  const name = el.getAttribute("name");
  if (name) {
    const same = fields.filter(x => x.getAttribute("name") === name);
    return scope + ":name:" + name + (same.length > 1 ? ":" + same.indexOf(el) : "");
  }
  return scope + ":field:" + fields.indexOf(el);
}
function nilai(el) {
  if (el instanceof HTMLInputElement && el.type === "checkbox") return {kind:"checked",value:el.checked};
  if (el instanceof HTMLInputElement && el.type === "radio") {
    const form = el.closest("form");
    const group = [...(form || document).querySelectorAll('input[type="radio"]')].filter(x => x.name === el.name);
    return {kind:"radio",value:group.find(x => x.checked)?.value ?? null};
  }
  if (el.isContentEditable) return {kind:"text",value:el.textContent};
  return {kind:"value",value:el.value};
}
function baca() {
  try {
    const data = JSON.parse(localStorage.getItem(storageKey()) || "{}");
    if (!data || typeof data !== "object" || Array.isArray(data)) return {};
    const now = Date.now();
    let berubah = false;
    Object.keys(data).forEach(key => {
      const item = data[key];
      if (!item || typeof item !== "object" || !Number.isFinite(item.savedAt)
        || now - item.savedAt > MASA_BERLAKU || item.savedAt > now + 60_000) {
        delete data[key];
        berubah = true;
      }
    });
    if (berubah) localStorage.setItem(storageKey(), JSON.stringify(data));
    return data;
  } catch {
    return {};
  }
}
function simpan(el) {
  if (!ready || !layakDisimpan(el)) return;
  try {
    const data = baca();
    data[identitas(el)] = { ...nilai(el), savedAt: Date.now() };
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
    const key = identitas(el);
    const item = data[key];
    if (!item) { restored.add(el); return; }
    // Jangan menimpa nilai yang sudah diisi oleh server atau mekanisme halaman.
    // Draf hanya mengisi kontrol yang masih kosong/default.
    if (item.kind === "checked" && el instanceof HTMLInputElement && el.type === "checkbox") {
      if (item.value === true && !el.checked) el.checked = true;
    } else if (item.kind === "radio" && el instanceof HTMLInputElement && el.type === "radio") {
      const form = el.closest("form");
      const group = [...(form || document).querySelectorAll('input[type="radio"]')].filter(x => x.name === el.name);
      if (!group.some(x => x.checked) && item.value !== null) el.checked = el.value === item.value;
    } else if (item.kind === "text" && el.isContentEditable) {
      if (!String(el.textContent || "").trim()) el.textContent = String(item.value || "");
    } else if (item.kind === "value" && "value" in el) {
      const current = String(el.value ?? "");
      if (current === "" && item.value !== "") {
        if (el instanceof HTMLSelectElement && ![...el.options].some(o => o.value === item.value)) {
          restored.add(el);
          return;
        }
        el.value = item.value;
      }
    }
    restored.add(el);
  });
}
document.addEventListener("input", event => simpan(event.target), true);
document.addEventListener("focusout", event => simpan(event.target), true);
function simpanSemua() {
  if (!ready) return;
  document.querySelectorAll("input,textarea,select,[contenteditable=true]").forEach(simpan);
}
window.addEventListener("pagehide", simpanSemua);
window.addEventListener("beforeunload", simpanSemua);
window.addEventListener("pageshow", () => pulihkan());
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
  if (started) return;
  started = true;
  ready = true;
  pulihkan();
  observer = new MutationObserver(records => records.forEach(record => record.addedNodes.forEach(node => {
    if (node instanceof Element) pulihkan(node);
  })));
  observer.observe(document.documentElement, {childList:true,subtree:true});
}
onAuthStateChanged(auth, user => {
  const nextUser = user?.uid || "guest";
  if (nextUser !== activeUser && started) {
    ready = false;
    started = false;
    observer?.disconnect();
    restored = new WeakSet();
  }
  activeUser = nextUser;
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", mulai, {once:true});
  else mulai();
});
