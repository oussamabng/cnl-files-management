// Rules for new passwords, used by the server (which decides) and by the screens (which help).
export const PASSWORD_MIN = 10;
const PASSWORD_MAX = 128;

/** Words everyone tries first. Compared without accents, digits or signs: "Admin-2026!" is "admin". */
const TOO_COMMON = new Set(
  "password passw motdepasse mdp secret admin administrateur administrator root user utilisateur azerty azertyuiop qwerty qwertyuiop bonjour bienvenue welcome algerie algeria alger cnl cnldrive drive test demo soleil letmein abcdef abcdefghij".split(
    " ",
  ),
);
const plain = (s: string) => s.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase();

/** Every character follows the previous one ("1234567890", "abcdefghij") or repeats it. */
const isSequence = (s: string) => {
  const steps = new Set([...s].slice(1).map((c, i) => c.charCodeAt(0) - s.charCodeAt(i)));
  return steps.size === 1 && Math.abs([...steps][0] ?? 9) <= 1;
};

/** What is wrong with this password, in words for the person; null when it is good. */
export function passwordProblem(password: string, about: string[] = []): string | null {
  if (password.length < PASSWORD_MIN) return `Le mot de passe doit avoir au moins ${PASSWORD_MIN} caractères.`;
  if (password.length > PASSWORD_MAX) return `Le mot de passe est trop long (${PASSWORD_MAX} caractères au maximum).`;
  const p = plain(password);
  const letters = p.replace(/[^a-z]/g, "");
  if (new Set(p).size < 5 || isSequence(p) || (letters && TOO_COMMON.has(letters)) || /^\d+$/.test(p))
    return "Ce mot de passe est trop facile à deviner. Essayez plusieurs mots à la suite, par exemple trois mots sans rapport.";
  for (const word of about.flatMap((a) => plain(a).split(/[^a-z0-9]+/)))
    if (word.length >= 4 && p.includes(word)) return "Le mot de passe ne doit pas contenir votre nom ni votre identifiant.";
  return null;
}
