// Names of the files this site saves. They are made from the names of files that came in, and one shared from another
// app can be called anything: "../../x", or a name holding the invisible marks that make "fdp.exe" read as "exe.pdf".

const MAX_NAME = 150; // characters, ending included; most systems stop at 255 bytes
const HIDDEN = /[\u0000-\u001f\u007f-\u009f\u200e\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g; // control characters and text direction marks
const RESERVED = /^(con|prn|aux|nul|com[0-9]|lpt[0-9])(?=\.|$)/i; // names Windows keeps for devices

/** A name that is only a name: no folders, no hidden characters, not too long, never empty. An ordinary one stays as it is. */
export function safeFileName(name, fallback = "file") {
  let s = String(name ?? "").replace(HIDDEN, "").replace(/[\\/:*?"<>|]+/g, "-").trim().replace(/^\.+/, "").replace(/[. ]+$/, "");
  s = s.replace(RESERVED, "_$1");
  const chars = [...s];
  if (chars.length > MAX_NAME) {
    const dot = s.lastIndexOf("."), end = dot > 0 && s.length - dot <= 6 ? [...s.slice(dot)] : [];
    s = chars.slice(0, MAX_NAME - end.length).join("") + end.join("");
  }
  return s || fallback;
}
