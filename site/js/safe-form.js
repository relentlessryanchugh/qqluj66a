// Fillable PDFs do their sums with small scripts. The ones Acrobat writes itself follow a few fixed patterns: a call to
// one of its own form functions with plain values, or sums on the values of other fields. Those can only fill in and format
// a field, so they may stay. Anything else is refused: the whole script has to fit the patterns, not just a part of it.
const CALLS = ["Simple_Calculate", "Range_Validate", "Number_Format", "Number_Keystroke", "Percent_Format", "Percent_Keystroke", "Date_Format", "Date_FormatEx",
  "Date_Keystroke", "Date_KeystrokeEx", "Time_Format", "Time_FormatEx", "Time_Keystroke", "Special_Format", "Special_Keystroke", "Special_KeystrokeEx"].join("|");
const S = "\u0001", V = "\u0002"; // stand for a text in quotes and for a number or a sum
const ARG = `(?:${S}|${V}|true|false|new Array\\((?:${S}(?:,${S})*)?\\)|\\[(?:${S}(?:,${S})*)?\\])`;
const ALL_CALLS = new RegExp(`^(?:AF(?:${CALLS})\\((?:${ARG}(?:,${ARG})*)?\\);*)+$`);
const SUM = new RegExp(`^event\\.value=${V};*$`);
const MAX_LENGTH = 20000, MAX_NESTING = 60;

/** True when a form script does nothing but fill in or format a field. */
export function isPlainFormScript(code) {
  if (typeof code !== "string" || code.length > MAX_LENGTH || /[\u0000-\u0008\u000e-\u001f\u2028\u2029]/.test(code)) return false;
  let s = code.replace(/^\s*\/\*[\s\S]*?\*\//, "") // Acrobat notes the formula in a comment in front
    .replace(/"(?:[^"\\\r\n]|\\[^\r\n]){0,250}"|'(?:[^'\\\r\n]|\\[^\r\n]){0,250}'/g, S);
  if (/["'`\\]/.test(s)) return false;
  s = s.replace(/(^|[^\w$.])(?:\d+\.?\d*|\.\d+)(?![\w$.])/g, `$1${V}`)
    .replace(/\s+/g, " ").replace(/ ?([^\w$ ]) ?/g, "$1").trim()
    .replace(new RegExp(`(?:\\bthis\\.)?\\bgetField\\(${S}\\)\\.value\\b`, "g"), V);
  for (let i = 0, was = ""; s !== was; i++) {
    if (i > MAX_NESTING) return false;
    was = s;
    s = s.replace(new RegExp(`(^|[=(,+*/-])[+-]${V}`, "g"), `$1${V}`)
      .replace(new RegExp(`${V}(?:[+*/-]${V})+`, "g"), V)
      .replace(new RegExp(`(?:\\bAFMakeNumber|(^|[=(,+*/-]))\\(${V}\\)`, "g"), `$1${V}`);
  }
  return ALL_CALLS.test(s) || SUM.test(s);
}
