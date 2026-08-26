/**
 * v0.1 α scaffold — see RFC 001 §7.1
 *
 * VoiceInput wraps the Web Speech API. v0.1 keeps the prop surface so
 * callers can wire it now; v0.2 will instantiate `SpeechRecognition`
 * (or `webkitSpeechRecognition`), push interim transcripts to `onText`,
 * and stop on unmount.
 */

export type VoiceInputProps = {
  readonly onText: (text: string, isFinal: boolean) => void;
  readonly lang?: string;
};

export function VoiceInput(_props: VoiceInputProps): React.ReactElement {
  // v0.1 α: render a disabled placeholder button. v0.2 will wire the
  // real SpeechRecognition lifecycle here.
  return (
    <button
      type="button"
      className="btn voice-input"
      disabled
      aria-label="Voice input (not yet implemented)"
      title="Voice input ships in v0.2"
    >
      🎙 Voice
    </button>
  );
}
