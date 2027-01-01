# Suggested replies

A live session can now detect a question from a final transcript line, generate a concise reply on the API, and stream that reply into the desktop overlay.

## How to get a reply

1. Save an OpenAI key in the overlay settings gear, or set `OPENAI_API_KEY`.
2. Start a session and let the transcript produce a final line.
3. If the line is a question, the overlay shows the detected question and a streaming suggested reply.
4. If auto-detect misses it, tap **Reply** to generate a suggestion from the latest transcript.

Pause stops new answer generation. Stop ends the session.

## Provider requirements

Reply generation uses the saved or environment OpenAI key on the API. The desktop overlay never holds the raw key.

Deepgram or Windows speech can still transcribe without OpenAI. Generated replies cannot. If no answer provider can run, the overlay shows a clear error instead of a made-up answer.

Without a knowledge base, replies must not pretend to know a CV or other private facts. They give general talking points and say when a personal fact is unknown.

When a CV or other source is selected and indexed, replies can use that material. Retrieval keeps a share of the excerpts from each selected source, so a longer knowledge base cannot crowd out the CV. If a question such as "Tell me about yourself" shares few keywords with the documents, retrieval keeps both the opening experience and the later education sections.

Interview and permitted-live-assistance sessions also send the selected field and role. Those replies stay tailored to that field and role, and specific enough to say out loud rather than a vague summary. A nurse interview should sound like nursing, not software.

The live overlay has a reply-style control: **Talking points** or **Full response**. Both styles ask for enough detail to speak for about 30 seconds to 2 minutes, using concrete experience from the selected session materials. Talking points are short bullets, one idea each. If the answer needs more detail, it adds more points rather than writing paragraphs. A full response asks for three to five paragraphs of spoken prose. Each source file is shown once. Replies must not invent metrics or present planned work as completed experience. The choice is saved on this machine and sent with Reply, so a new reply follows the selected style even if the previous answer used the other style. When a live answer is already on screen, switching the control generates the other style for that same question. Both versions are kept for the current question, so switching back shows the saved version without another model call. The first answer still generates only the selected style. If capture is not running, or there is no current question and answer, switching only saves the style for the next reply. The mobile companion shows the desktop answer. Its reply-style control asks the session to change style, and that switch also generates the other style when a live answer exists. The phone still does not listen or use the microphone.

## History and usage

Completed answers are stored only when session history is set to save. Discarded sessions keep no answer events. `session.usage.updated` includes `answerTokens`.

Application logs must not include transcript text, answer text, or API keys.
