// The owner's answer buttons for a waiting question (kit pending answer): 辦公室 (office.js), its task cards (tasks.js)
// and a pane's header (header.js). kit mod 1.135 (#427): the Agents panel's 關係 tab (the agents as cards, who talks
// to whom, what needs a look), whose file this was, is gone; what it drew is in 辦公室.
import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { btn, canSignHere, NO_SIGN, signed, answeringNow, answeringWord, failedAnswer } from "./common.js";

// waiting for you this long: Herdr's own Agents list shows it red (agents.js waitingNow)
export const LONG_WAIT = 10 * 60000;
export const SELF = "照 decide-yourself 規則自己決定，做完說一聲";
// a pending you answer in one click (kit pending answer, kit api 1.27): an owner's OK, not 放行 (decided in the Kit panel)
export const answerable = (p) => Boolean(p?.kind === "owner" && p.id && p.answer && !/^allow-/.test(p.id));
// a waiting item's text, and under it its buttons (answerRow): a task card's other questions (tasks.js cardView)
export function answerBox(t, z, p, text, onAnswer, opts = {}) {
  return v_flex().flex_1().min_w(0).gap(opts.roomy ? 6 : 3).child(div().child(text)).children(opts.more ?? []).child(answerRow(t, z, p, onAnswer, opts).flex_wrap());
}
// its buttons in one row (a pane's header puts them beside the question: header.js). roomy: 辦公室's (kit mod 1.112: 26
// tall; the choice that says 建議 solid, the others bordered)
// 你自己決定 only where the agent can decide: a 要你做 (only you can: a key, a password, typing in that cell) has none,
// as a press there answers nothing (two such answers were pressed by mistake on 12/07)
export const selfOk = (p) => !/^要你(做|親口)/.test(String(p?.what ?? ""));
// kit mod 1.103 (#251): greyed only while this question's own answer is on its way (not behind a kit sync or another
// question); the one pressed says 送出中… (common.js takeAnswer)
export function answerRow(t, z, p, onAnswer, { roomy = false, armed = null } = {}) {
  const row = h_flex().gap(roomy ? 8 : 4).items_center(), sending = answeringNow(p), off = sending != null, say = (c, label) => (sending === c ? answeringWord(p) : label);
  if (signed(p) && !canSignHere()) return row.child(div().text_size(z - 2).text_color(t.muted).child(NO_SIGN));
  if (signed(p) && !roomy) row.child(div().flex_none().px(5).rounded(4).border_1().border_color(t.border).text_size(z - 2.5).text_color(t.muted).child("要按指紋"));
  // roomy (辦公室; kit mod 1.119, #295 §3 題目, the phone's): the recommended answer solid (one that says 建議, else the
  // first), the rest bordered, 你自己決定 as words; armed (等你 by keyboard): the one Enter sends is the solid one
  const rec = p.choices.find((c) => /建議/.test(c)) ?? p.choices[0];
  const look = (c) => (!roomy ? { tiny: true } : { small: true, kind: (armed ? c === armed : c === rec && !signed(p)) ? "primary" : "outline" });
  // kit mod 1.114 (ui-feel, as Slack's failed message): kit didn't take it: on this question in red, why, and 重試 (the same answer)
  const failed = off ? null : failedAnswer(p);
  if (failed) row.child(div().id(`kit-graph-failed-${p.id}`).flex_none().max_w(320).truncate().text_size(z - 1).text_color(t.ansi1).child(`✕ 沒送出：${failed.why || "kit 沒收下"}`))
    .child(btn(t, z, `kit-graph-retry-${p.id}`, "重試", { ...(roomy ? { small: true } : { tiny: true }), kind: "outline", on: (cx) => onAnswer(p, failed.text, cx) }));
  for (const [n, c] of p.choices.entries()) row.child(btn(t, z, `kit-graph-answer-${p.id}-${n}`, say(c, c), { ...look(c), off, on: (cx) => onAnswer(p, c, cx) }));
  // kit mod 1.274 (#1264): one to sign has no solid button and says so after them, as on the phone
  if (signed(p) && roomy) row.child(div().flex_none().text_size(z - 1.5).text_color(t.muted).child("按了要指紋"));
  if (!selfOk(p)) return row;
  return row.child(btn(t, z, `kit-graph-answer-${p.id}-self`, say(SELF, "你自己決定"), { ...(roomy ? { roomy: true, kind: armed === SELF ? "primary" : "text" } : { tiny: true }), off, on: (cx) => onAnswer(p, SELF, cx) }));
}
