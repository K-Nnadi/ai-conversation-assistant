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

When a CV or other source is selected and indexed, replies can use that material. Retrieval prefers chunks that share keywords with the question. If none match, the opening chunks of the selected sources are still sent, so a question such as "Tell me about yourself" can use the CV.

Interview and permitted-live-assistance sessions also send the selected field and role. Those replies are first-person talking points, tailored to that field and role, and specific enough to say out loud rather than a vague summary. A nurse interview should sound like nursing, not software. The overlay and mobile companion show each point as its own line.

## History and usage

Completed answers are stored only when session history is set to save. Discarded sessions keep no answer events. `session.usage.updated` includes `answerTokens`.

Application logs must not include transcript text, answer text, or API keys.
