/**
 * Integrasi Google Drive - Website Absensi Sekolah
 * Deploy sebagai Web App, Execute as Me.
 * Endpoint memverifikasi Firebase ID token dan memakai token pengguna
 * untuk seluruh operasi Firestore agar Firestore Rules tetap berlaku.
 */

const CONFIG = Object.freeze({
  PROJECT_ID: "website-absensi-2ec99",
  API_KEY: "AIzaSyAihfDaXPkFg55muOccKVWn4lv6WxUuIiQ",
  ROOT_FOLDER_ID: "18k_1hQi2HU8F70A9PDCm2we2VIZU_LuZ",
  MAX_BYTES: 20 * 1024 * 1024,
  ALLOWED_MIME: [
    "application/pdf",
    "application/msword",
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    "application/vnd.ms-powerpoint",
    "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    "application/vnd.ms-excel",
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    "image/jpeg",
    "image/png"
  ]
});

function doGet() {
  return ContentService.createTextOutput(
    "Integrasi Drive Website Absensi Sekolah aktif."
  ).setMimeType(ContentService.MimeType.TEXT);
}

function doPost(e) {
  var requestId = "";
  var result;
  try {
    var raw = e && e.parameter && e.parameter.payload
      ? e.parameter.payload
      : (e && e.postData && e.postData.contents ? e.postData.contents : "");
    if (!raw) throw new Error("Payload unggahan tidak ditemukan.");
    var request = JSON.parse(raw);
    requestId = String(request.requestId || "");
    result = uploadMateri_(request);
  } catch (error) {
    result = { ok: false, message: safeMessage_(error) };
  }

  var message = JSON.stringify({
    source: "absensi-drive-upload",
    requestId: requestId,
    result: result
  }).replace(/</g, "\\u003c");

  return HtmlService.createHtmlOutput(
    '<!doctype html><html><body><script>' +
    'window.parent.postMessage(' + message + ',"*");' +
    '</script></body></html>'
  );
}

function uploadMateri_(request) {
  if (!request || typeof request !== "object") {
    throw new Error("Data unggahan tidak valid.");
  }

  var token = String(request.idToken || "");
  var uid = String(request.uid || "");
  var classId = String(request.idKelas || "");
  var title = String(request.judulMateri || "").trim();
  var description = String(request.deskripsi || "").trim();
  var fileName = String(request.fileName || "materi");
  var mimeType = String(request.mimeType || "");
  var base64 = String(request.fileBase64 || "");

  if (!token || !uid || !classId || !title || !base64) {
    throw new Error("Data wajib unggah belum lengkap.");
  }
  if (title.length > 120 || description.length > 1500) {
    throw new Error("Judul atau deskripsi terlalu panjang.");
  }
  if (CONFIG.ALLOWED_MIME.indexOf(mimeType) === -1) {
    throw new Error("Format berkas tidak diizinkan.");
  }

  var identity = verifyFirebaseToken_(token, uid);
  var profile = getFirestoreDocument_(
    "sekolah/utama/pengguna/" + encodeURIComponent(uid), token
  );
  if (!profile) throw new Error("Profil akun tidak ditemukan.");

  var roles = Array.isArray(profile.peran) ? profile.peran : [];
  var status = String(profile.statusAkun || profile["Status akun "] || "")
    .trim().toLowerCase();
  if (status !== "aktif") throw new Error("Akun belum aktif.");

  var isManager = roles.some(function(role) {
    return ["developer_admin", "super_admin", "admin"].indexOf(role) !== -1;
  });
  var isTeacher = roles.indexOf("guru") !== -1;
  if (!isManager && !isTeacher) {
    throw new Error("Akun tidak memiliki izin mengunggah materi.");
  }

  var classData = getFirestoreDocument_(
    "sekolah/utama/kelas/" + encodeURIComponent(classId), token
  );
  if (!classData) throw new Error("Data kelas tidak ditemukan.");
  if (String(classData.statusKelas || "").trim().toLowerCase() !== "aktif") {
    throw new Error("Kelas sedang tidak aktif.");
  }
  if (!isManager &&
      classData.guruPengampu !== uid &&
      classData.dibuatOleh !== uid) {
    throw new Error("Guru tidak ditugaskan pada kelas ini.");
  }

  var bytes;
  try {
    bytes = Utilities.base64Decode(base64);
  } catch (decodeError) {
    throw new Error("Isi berkas tidak dapat dibaca.");
  }
  if (!bytes.length || bytes.length > CONFIG.MAX_BYTES) {
    throw new Error("Ukuran berkas harus lebih dari 0 dan maksimal 20 MB.");
  }

  var root = DriveApp.getFolderById(CONFIG.ROOT_FOLDER_ID);
  var classFolder = getOrCreateClassFolder_(root, classId, classData.namaKelas);
  var safeFileName = sanitizeFileName_(fileName);
  var blob = Utilities.newBlob(bytes, mimeType, safeFileName);
  var file = classFolder.createFile(blob);
  var sharedEmails = [];

  try {
    file.setDescription(
      "Materi: " + title +
      "\nKelas: " + String(classData.namaKelas || classId) +
      "\nDiunggah oleh UID: " + uid
    );

    var recipients = {};
    recipients[identity.email.toLowerCase()] = true;
    getActiveClassMemberEmails_(classId, token).forEach(function(email) {
      recipients[email.toLowerCase()] = true;
    });

    Object.keys(recipients).forEach(function(email) {
      file.addViewer(email);
      sharedEmails.push(email);
    });

    var now = new Date();
    var extension = (safeFileName.split(".").pop() || "FILE").toUpperCase();
    var teacherName = String(
      profile.namaLengkap || profile["Nama lengkap "] ||
      identity.displayName || "Guru"
    );
    var documentId = Utilities.getUuid().replace(/-/g, "");
    var metadata = {
      idKelas: classId,
      judulMateri: title,
      deskripsi: description,
      namaGuru: teacherName,
      statusMateri: "aktif",
      jenisFile: extension,
      fileMateri: file.getUrl(),
      namaFile: safeFileName,
      pathStorage: "google-drive/" + classId + "/" + file.getId(),
      ukuranFile: bytes.length,
      diunggahOleh: uid,
      dibuatPada: now.toISOString(),
      driveFileId: file.getId(),
      driveFolderId: classFolder.getId(),
      penyimpanan: "google_drive"
    };

    createFirestoreMateri_(documentId, metadata, token);

    return {
      ok: true,
      message: "Materi tersimpan di Google Drive dan metadata berhasil dicatat.",
      documentId: documentId,
      fileId: file.getId(),
      fileName: safeFileName,
      fileUrl: file.getUrl(),
      folderId: classFolder.getId(),
      folderName: classFolder.getName()
    };
  } catch (error) {
    try {
      file.setTrashed(true);
    } catch (cleanupError) {
      console.error("Gagal membersihkan file setelah proses gagal: " + cleanupError);
    }
    throw new Error(
      "Proses penyimpanan atau pembagian file gagal. " + safeMessage_(error)
    );
  }
}

function verifyFirebaseToken_(idToken, expectedUid) {
  var url = "https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=" +
    encodeURIComponent(CONFIG.API_KEY);
  var response = UrlFetchApp.fetch(url, {
    method: "post",
    contentType: "application/json",
    payload: JSON.stringify({ idToken: idToken }),
    muteHttpExceptions: true
  });
  var code = response.getResponseCode();
  var data = JSON.parse(response.getContentText() || "{}");
  if (code !== 200 || !data.users || !data.users.length) {
    throw new Error("Sesi login Firebase tidak valid atau sudah kedaluwarsa.");
  }
  var user = data.users[0];
  if (user.localId !== expectedUid) throw new Error("Identitas akun tidak cocok.");
  if (!user.email) throw new Error("Akun Google tidak memiliki email.");
  return { uid: user.localId, email: user.email, displayName: user.displayName || "" };
}

function getFirestoreDocument_(documentPath, idToken) {
  var url = "https://firestore.googleapis.com/v1/projects/" +
    CONFIG.PROJECT_ID + "/databases/(default)/documents/" + documentPath;
  var response = UrlFetchApp.fetch(url, {
    method: "get",
    headers: { Authorization: "Bearer " + idToken },
    muteHttpExceptions: true
  });
  var code = response.getResponseCode();
  if (code === 404) return null;
  if (code !== 200) {
    throw new Error("Tidak dapat membaca data Firestore (" + code + "). Periksa Firestore Rules.");
  }
  var document = JSON.parse(response.getContentText());
  return decodeFirestoreFields_(document.fields || {});
}

function getActiveClassMemberEmails_(classId, idToken) {
  var url = "https://firestore.googleapis.com/v1/projects/" +
    CONFIG.PROJECT_ID + "/databases/(default)/documents:runQuery";
  var body = {
    structuredQuery: {
      from: [{ collectionId: "anggotaKelas" }],
      where: {
        compositeFilter: {
          op: "AND",
          filters: [
            { fieldFilter: { field: { fieldPath: "idKelas" }, op: "EQUAL",
              value: { stringValue: classId } } },
            { fieldFilter: { field: { fieldPath: "statusKeanggotaan" }, op: "EQUAL",
              value: { stringValue: "aktif" } } }
          ]
        }
      }
    }
  };
  var response = UrlFetchApp.fetch(url, {
    method: "post",
    contentType: "application/json",
    headers: { Authorization: "Bearer " + idToken },
    payload: JSON.stringify(body),
    muteHttpExceptions: true
  });
  var code = response.getResponseCode();
  if (code !== 200) {
    throw new Error("Tidak dapat memverifikasi daftar anggota kelas (" + code + ").");
  }
  var rows = JSON.parse(response.getContentText() || "[]");
  var emails = [];
  rows.forEach(function(row) {
    if (!row.document || !row.document.fields) return;
    var member = decodeFirestoreFields_(row.document.fields);
    var email = String(member.email || "").trim();
    if (email && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      emails.push(email);
    }
  });
  return emails.filter(function(email, index, all) {
    return all.indexOf(email) === index;
  });
}

function createFirestoreMateri_(documentId, data, idToken) {
  var url = "https://firestore.googleapis.com/v1/projects/" +
    CONFIG.PROJECT_ID + "/databases/(default)/documents/materi?documentId=" +
    encodeURIComponent(documentId);
  var fields = {};
  Object.keys(data).forEach(function(key) {
    var value = data[key];
    if (typeof value === "number") {
      fields[key] = { integerValue: String(value) };
    } else {
      fields[key] = { stringValue: String(value) };
    }
  });
  fields.dibuatPada = { timestampValue: data.dibuatPada };
  var response = UrlFetchApp.fetch(url, {
    method: "post",
    contentType: "application/json",
    headers: { Authorization: "Bearer " + idToken },
    payload: JSON.stringify({ fields: fields }),
    muteHttpExceptions: true
  });
  if (response.getResponseCode() !== 200) {
    throw new Error(
      "Metadata Firestore gagal disimpan (" + response.getResponseCode() +
      "). Periksa izin create pada koleksi materi."
    );
  }
}

function getOrCreateClassFolder_(root, classId, className) {
  var properties = PropertiesService.getScriptProperties();
  var key = "CLASS_FOLDER_" + classId;
  var savedId = properties.getProperty(key);
  if (savedId) {
    try {
      var savedFolder = DriveApp.getFolderById(savedId);
      var parents = savedFolder.getParents();
      while (parents.hasNext()) {
        if (parents.next().getId() === root.getId()) return savedFolder;
      }
    } catch (error) {
      // Folder cache tidak valid; buat ulang di folder root yang dikonfigurasi.
    }
    properties.deleteProperty(key);
  }
  var folder = root.createFolder(sanitizeFolderName_(className || classId));
  properties.setProperty(key, folder.getId());
  return folder;
}

function decodeFirestoreFields_(fields) {
  var result = {};
  Object.keys(fields || {}).forEach(function(key) {
    result[key] = decodeFirestoreValue_(fields[key]);
  });
  return result;
}

function decodeFirestoreValue_(value) {
  if (!value) return null;
  if (Object.prototype.hasOwnProperty.call(value, "stringValue")) return value.stringValue;
  if (Object.prototype.hasOwnProperty.call(value, "booleanValue")) return value.booleanValue;
  if (Object.prototype.hasOwnProperty.call(value, "integerValue")) return Number(value.integerValue);
  if (Object.prototype.hasOwnProperty.call(value, "doubleValue")) return Number(value.doubleValue);
  if (Object.prototype.hasOwnProperty.call(value, "timestampValue")) return value.timestampValue;
  if (Object.prototype.hasOwnProperty.call(value, "nullValue")) return null;
  if (value.arrayValue) return (value.arrayValue.values || []).map(decodeFirestoreValue_);
  if (value.mapValue) return decodeFirestoreFields_(value.mapValue.fields || {});
  return null;
}

function sanitizeFileName_(name) {
  var clean = String(name || "materi")
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, "_")
    .trim().slice(0, 140);
  return clean || "materi";
}

function sanitizeFolderName_(name) {
  var clean = String(name || "Kelas")
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, "_")
    .trim().slice(0, 80);
  return clean || "Kelas";
}

function safeMessage_(error) {
  return String(error && error.message ? error.message : error)
    .replace(/[\r\n]+/g, " ").slice(0, 500);
}
