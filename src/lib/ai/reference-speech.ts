// Both approved Seed routes accept a single prompt. Keep direction out of the
// stored script, asset name, captions and speech-fit calculations.
const direction = [
  'Only @Audio1 speaks. Match that speaker’s timbre, accent, pronunciation, pace and natural pauses from the first word through the last.',
  'Keep the same conversational delivery across sentences. Dry speech only, with silence between phrases. No music, sound effects or other voices.',
  'Speak only these exact words:',
].join(' ');
export const referenceScriptLimit = 3000 - direction.length - 3;

export function referenceScriptIssue(text: string) {
  const words = text.trim();
  if (!words) return 'Enter the words to speak.';
  if (words.length > referenceScriptLimit) return `Use up to ${referenceScriptLimit} characters per take. Split longer scripts between sentences.`;
  if (/@audio\s*\d+/i.test(words)) return 'Remove audio references from the script. Choose the speaker using the recording selector.';
  return '';
}

export function referenceSpeechInput(text: string) {
  const issue = referenceScriptIssue(text);
  if (issue) throw new Error(issue);
  return `${direction}\n“${text.trim()}”`;
}
