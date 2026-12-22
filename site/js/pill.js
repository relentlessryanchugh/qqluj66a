// The coloured pill that slides to the chosen button of a radio group. It only follows aria-checked, so whoever owns
// the group sets that as before.
const BOX = new ResizeObserver((entries) => { for (const e of entries) place(e.target); });

function place(group) {
  const on = group.querySelector('[aria-checked="true"]'), pill = group.querySelector(":scope > .pill");
  if (!pill) return;
  pill.classList.toggle("none", !on);
  if (!on?.offsetWidth) return;
  const first = !pill.style.width;
  if (first) pill.style.transition = "none"; // it starts in its place, it does not fly in
  pill.style.width = `${on.offsetWidth}px`;
  pill.style.height = `${on.offsetHeight}px`;
  pill.style.transform = `translate(${on.offsetLeft}px, ${on.offsetTop}px)`;
  if (first) requestAnimationFrame(() => { pill.style.transition = ""; });
}

export function slidingPill(group) {
  const pill = document.createElement("i");
  pill.className = "pill";
  pill.setAttribute("aria-hidden", "true");
  group.prepend(pill);
  group.classList.add("has-pill");
  new MutationObserver(() => place(group)).observe(group, { subtree: true, attributes: true, attributeFilter: ["aria-checked", "hidden"] });
  BOX.observe(group);
  place(group);
}
