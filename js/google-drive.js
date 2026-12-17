// Integrasi Google Drive per akun guru.
// Ganti nilai ini dengan OAuth 2.0 Client ID tipe Web dari Google Cloud Console.
const GOOGLE_OAUTH_CLIENT_ID = "ISI_CLIENT_ID_OAUTH_WEB_DI_SINI";
const DRIVE_SCOPE = "https://www.googleapis.com/auth/drive.file https://www.googleapis.com/auth/userinfo.email";

let tokenClient = null;
let accessToken = "";
let tokenExpiresAt = 0;
let gisPromise = null;

function ensureConfigured() {
  if (!GOOGLE_OAUTH_CLIENT_ID || GOOGLE_OAUTH_CLIENT_ID.includes("ISI_CLIENT_ID")) {
    throw new Error("Google OAuth Client ID belum dipasang. Integrasi Drive belum dapat digunakan.");
  }
}

function loadGoogleIdentity() {
  if (window.google?.accounts?.oauth2) return Promise.resolve();
  if (gisPromise) return gisPromise;
  gisPromise = new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = "https://accounts.google.com/gsi/client";
    script.async = true;
    script.defer = true;
    script.onload = () => window.google?.accounts?.oauth2
      ? resolve()
      : reject(new Error("Google Identity Services tidak tersedia."));
    script.onerror = () => reject(new Error("Gagal memuat layanan login Google."));
    document.head.appendChild(script);
  });
  return gisPromise;
}

// Muat Google Identity Services lebih awal saat halaman dibuka.
 // Dengan begitu, permintaan token saat tombol Drive ditekan tidak perlu
 // menunggu unduhan skrip eksternal terlebih dahulu.
export function prepareDriveConnection() {
  // Jangan memuat skrip Google jika OAuth Client ID belum dikonfigurasi.
  if (!GOOGLE_OAUTH_CLIENT_ID || GOOGLE_OAUTH_CLIENT_ID.includes("ISI_CLIENT_ID")) {
    return Promise.resolve(false);
  }
  return loadGoogleIdentity();
}

export async function getDriveAccessToken(forcePrompt = false) {
  ensureConfigured();
  // Hindari await jika GIS sudah siap agar requestAccessToken dapat
  // dipanggil langsung dalam konteks klik pengguna.
  if (!window.google?.accounts?.oauth2) {
    await loadGoogleIdentity();
  }
  if (!forcePrompt && accessToken && Date.now() < tokenExpiresAt - 60000) {
    return accessToken;
  }
  return new Promise((resolve, reject) => {
    tokenClient = window.google.accounts.oauth2.initTokenClient({
      client_id: GOOGLE_OAUTH_CLIENT_ID,
      scope: DRIVE_SCOPE,
      include_granted_scopes: true,
      callback: response => {
        if (response.error || !response.access_token) {
          reject(new Error(response.error_description || response.error || "Izin Google Drive tidak diberikan."));
          return;
        }
        accessToken = response.access_token;
        tokenExpiresAt = Date.now() + (Number(response.expires_in) || 3600) * 1000;
        resolve(accessToken);
      },
      error_callback: error => reject(new Error(error?.message || "Jendela izin Google tidak dapat dibuka."))
    });
    tokenClient.requestAccessToken({ prompt: forcePrompt ? "consent" : "" });
  });
}

async function driveRequest(token, url, options = {}) {
  const response = await fetch(url, {
    ...options,
    headers: {
      Authorization: "Bearer " + token,
      ...(options.headers || {})
    }
  });
  if (!response.ok) {
    const body = await response.text().catch(() => "");
    let message = body;
    try {
      const parsed = JSON.parse(body);
      message = parsed.error?.message || body;
    } catch {}
    throw new Error("Google Drive (" + response.status + "): " + (message || response.statusText).slice(0, 240));
  }
  return response.status === 204 ? null : response.json();
}

export async function getDriveAccountEmail() {
  const token = await getDriveAccessToken();
  const response = await fetch("https://www.googleapis.com/oauth2/v3/userinfo", { headers: { Authorization: "Bearer " + token } });
  if (!response.ok) throw new Error("Tidak dapat memeriksa akun Google Drive.");
  const data = await response.json();
  return String(data.email || "").trim().toLowerCase();
}

export async function createClassFolder(className, classId) {
  const token = await getDriveAccessToken();
  const data = await driveRequest(token,
    "https://www.googleapis.com/drive/v3/files?fields=id,name,mimeType,webViewLink",
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: "Materi Kelas - " + String(className || classId).trim(),
        mimeType: "application/vnd.google-apps.folder",
        appProperties: { absensiClassId: String(classId) }
      })
    }
  );
  return {
    folderId: data.id,
    folderName: data.name,
    folderUrl: data.webViewLink || "https://drive.google.com/drive/folders/" + data.id
  };
}

export async function setFolderMemberAccess(folderId, emails, role = "reader") {
  if (!folderId) throw new Error("Folder Drive kelas belum dibuat.");
  if (!["reader", "writer"].includes(role)) throw new Error("Jenis akses tidak valid.");
  const token = await getDriveAccessToken();
  const current = await driveRequest(token,
    "https://www.googleapis.com/drive/v3/files/" + encodeURIComponent(folderId) +
    "/permissions?fields=permissions(id,emailAddress,role,type)",
    { method: "GET" }
  );
  const permissions = current.permissions || [];
  const uniqueEmails = [...new Set((emails || [])
    .map(value => String(value || "").trim().toLowerCase())
    .filter(value => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)))];
  let created = 0, updated = 0, skipped = 0;
  for (const email of uniqueEmails) {
    const existing = permissions.find(p =>
      p.type === "user" && String(p.emailAddress || "").toLowerCase() === email
    );
    if (existing?.role === "owner") { skipped++; continue; }
    if (existing) {
      if (existing.role !== role) {
        await driveRequest(token,
          "https://www.googleapis.com/drive/v3/files/" + encodeURIComponent(folderId) +
          "/permissions/" + encodeURIComponent(existing.id) + "?fields=id,role",
          { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ role }) }
        );
        updated++;
      } else skipped++;
    } else {
      await driveRequest(token,
        "https://www.googleapis.com/drive/v3/files/" + encodeURIComponent(folderId) +
        "/permissions?sendNotificationEmail=false&fields=id,role",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ type: "user", role, emailAddress: email })
        }
      );
      created++;
    }
  }
  return { total: uniqueEmails.length, created, updated, skipped, role };
}

function uploadChunk(sessionUrl, token, chunk, start, total, onProgress) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", sessionUrl, true);
    xhr.setRequestHeader("Content-Range", "bytes " + start + "-" + (start + chunk.size - 1) + "/" + total);
    xhr.setRequestHeader("Content-Type", "application/octet-stream");
    xhr.upload.onprogress = event => {
      if (event.lengthComputable && onProgress) onProgress(start + event.loaded, total);
    };
    xhr.onload = () => {
      if (xhr.status === 308) resolve({ done: false });
      else if (xhr.status === 200 || xhr.status === 201) {
        try { resolve({ done: true, file: JSON.parse(xhr.responseText) }); }
        catch { reject(new Error("Respons unggahan Google Drive tidak valid.")); }
      } else reject(new Error("Unggahan Drive gagal (" + xhr.status + "): " + (xhr.responseText || "").slice(0, 180)));
    };
    xhr.onerror = () => reject(new Error("Koneksi unggahan ke Google Drive terputus."));
    xhr.onabort = () => reject(new Error("Unggahan dibatalkan."));
    xhr.send(chunk);
  });
}

export async function uploadFileToDrive(folderId, file, onProgress = () => {}) {
  if (!folderId) throw new Error("Folder Drive kelas belum tersedia.");
  if (!file || !file.size) throw new Error("Pilih berkas terlebih dahulu.");
  const token = await getDriveAccessToken();
  const mimeType = file.type || "application/octet-stream";
  const metadata = {
    name: file.name,
    mimeType,
    parents: [folderId]
  };
  const startResponse = await fetch(
    "https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&fields=id,name,mimeType,size,webViewLink",
    {
      method: "POST",
      headers: {
        Authorization: "Bearer " + token,
        "Content-Type": "application/json; charset=UTF-8",
        "X-Upload-Content-Type": mimeType,
        "X-Upload-Content-Length": String(file.size)
      },
      body: JSON.stringify(metadata)
    }
  );
  if (!startResponse.ok) {
    const detail = await startResponse.text().catch(() => "");
    throw new Error("Gagal memulai unggahan Drive (" + startResponse.status + "): " + detail.slice(0, 200));
  }
  const sessionUrl = startResponse.headers.get("Location");
  if (!sessionUrl) throw new Error("Google Drive tidak mengirim alamat sesi unggahan.");
  const chunkSize = 8 * 1024 * 1024;
  let uploaded = 0;
  let result = null;
  while (uploaded < file.size) {
    const end = Math.min(uploaded + chunkSize, file.size);
    const chunk = file.slice(uploaded, end);
    const response = await uploadChunk(sessionUrl, token, chunk, uploaded, file.size, onProgress);
    uploaded = end;
    if (response.done) result = response.file;
    onProgress(uploaded, file.size);
  }
  if (!result) {
    throw new Error("Drive belum mengonfirmasi penyelesaian unggahan. Periksa folder Drive sebelum mengulang agar tidak membuat duplikat.");
  }
  return {
    id: result.id,
    name: result.name || file.name,
    mimeType: result.mimeType || mimeType,
    size: Number(result.size || file.size),
    webViewLink: result.webViewLink || "https://drive.google.com/file/d/" + result.id + "/view"
  };
}
