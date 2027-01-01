// Spoken replies: what counts as a say command, and which ones on a chat page are new. No Electron here, so it can be tested.
//
// An agent asks to be heard with a code block holding one object:
//   {"say": "I'd check the dates first.", "voice": "bf_emma"}
// A command can only make sound.

export const DEFAULT_VOICE = 'bf_emma';
export const LONGEST = 600;
const QUIET = 4000; // after a chat is opened, what appears was already there
const HISTORY = 3; // this many at once just after a new chat got its address is an old chat, not a reply

export const SPEAKING_GUIDE = `You can speak to me aloud. When something is worth hearing, put only those words in a code block like this:

\`\`\`json
{"say": "<the words>", "voice": "${DEFAULT_VOICE}"}
\`\`\`

The app speaks it and I still see the block. Keep it short and natural, at most one per reply, and write everything else as usual.`;

// The command in one code block, or null. A half-written block does not parse, so it waits until it is whole.
export const parseSay = (text) => {
  let value;
  try { value = JSON.parse(String(text || '').trim()); } catch { return null; }
  if (!value || typeof value !== 'object' || typeof value.say !== 'string') return null;
  const say = value.say.replace(/\s+/g, ' ').trim();
  if (!say || /^<[^<>]*>$/.test(say)) return null; // the example in the guide
  const voice = /^[a-z]{2}_[a-z0-9]+$/.test(value.voice) ? value.voice : DEFAULT_VOICE;
  return { say: say.slice(0, LONGEST), voice };
};

// A page with no conversation yet; its first message gives it an address.
const isBlank = (address) => /\/new\/?$/.test(String(address || '').split(/[?#]/)[0]);

export const startListening = () => ({ address: null, heard: new Map(), quietUntil: 0, fromBlank: false });

// Takes the page as it is now (its address and the text of its code blocks, in order) and gives the commands to speak.
export const listen = (before, { address, blocks }, now) => {
  let { heard, quietUntil, fromBlank } = before;
  if (address !== before.address) {
    // switching on, or opening another chat: nothing on it is new. A new chat getting its address is the same chat.
    if (before.address !== null && isBlank(before.address) && !isBlank(address)) fromBlank = true;
    else {
      heard = new Map();
      quietUntil = now + QUIET;
      fromBlank = false;
    }
  }
  const commands = blocks.map(parseSay).filter(Boolean);
  // the same words twice are two commands; a page drawing itself again is not
  const counts = new Map();
  const marked = commands.map((command) => {
    const key = `${command.voice} ${command.say}`;
    counts.set(key, (counts.get(key) || 0) + 1);
    return { command, fresh: counts.get(key) > (heard.get(key) || 0) };
  });
  const next = new Map(heard);
  for (const [key, count] of counts) next.set(key, Math.max(count, next.get(key) || 0));
  // only what comes after the last one already heard: older messages loaded by scrolling up appear above it
  const last = marked.findLastIndex((item) => !item.fresh);
  let say = marked.slice(last + 1).map((item) => item.command);
  if (now < quietUntil || (fromBlank && say.length >= HISTORY)) say = [];
  return { listening: { address, heard: next, quietUntil, fromBlank }, say };
};
