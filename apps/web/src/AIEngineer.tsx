
import { useState } from "react";

interface ToolTrace {
  name: string;
  arguments: unknown;
  result: unknown;
  durationMs: number;
}

interface Diagnostic {
  question: string;
  answer: string;
  trace: ToolTrace[];
  totalTokens: number;
  rounds: number;
}

export default function AIEngineer({
  deviceId,
}: {
  deviceId?: string;
}) {
  const [question, setQuestion] = useState("");
  const [history, setHistory] =
    useState<Diagnostic[]>([]);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  async function ask(text: string) {
    if (!text.trim() || loading) return;

    setLoading(true);
    setError("");
    setQuestion("");

    try {
      const response = await fetch(
        "http://localhost:3001/api/ai/chat",
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            question: text,
            deviceId,
          }),
        }
      );

      const data = await response.json();

      if (!response.ok) {
        throw new Error(
          data.error ?? "AI request failed"
        );
      }

      setHistory((previous) => [
        ...previous,
        {
          question: text,
          answer: data.answer,
          trace: data.trace ?? [],
          totalTokens: data.totalTokens,
          rounds: data.rounds,
        },
      ]);
    } catch (error) {
      setError(
        error instanceof Error
          ? error.message
          : String(error)
      );
    } finally {
      setLoading(false);
    }
  }

  return (
    <section className="panel ai-engineer">
      <h3>AI Engineer</h3>

      <p>
        Evidence-based physical system diagnostics
      </p>

      <div className="ai-suggestions">
        {[
          "Is my device healthy?",
          "Is the IMU level and stationary?",
          "Analyze vibration frequency",
          "Did the device experience an impact?",
        ].map((text) => (
          <button
            key={text}
            disabled={loading}
            onClick={() => void ask(text)}
          >
            {text}
          </button>
        ))}
      </div>

      <div className="ai-history">
        {history.map((item, index) => (
          <article key={index}>
            <div className="ai-question">
              {item.question}
            </div>

            {item.trace.map((tool, i) => (
              <details
                className="tool-trace"
                key={i}
              >
                <summary>
                  {tool.name} · {tool.durationMs} ms
                </summary>

                <pre>
                  {JSON.stringify({
                    arguments: tool.arguments,
                    result: tool.result,
                  }, null, 2)}
                </pre>
              </details>
            ))}

            <div className="ai-answer">
              {item.answer}
            </div>

            <p>
              {item.rounds} LLM rounds ·{" "}
              {item.totalTokens} tokens
            </p>
          </article>
        ))}

        {loading && (
          <p>Investigating device telemetry...</p>
        )}

        {error && (
          <p className="offline">{error}</p>
        )}
      </div>

      <form
        className="ai-input"
        onSubmit={(event) => {
          event.preventDefault();
          void ask(question);
        }}
      >
        <input
          value={question}
          onChange={(event) =>
            setQuestion(event.target.value)
          }
          placeholder="Ask about your device..."
          maxLength={2000}
          disabled={loading}
        />

        <button
          disabled={loading || !question.trim()}
        >
          Analyze
        </button>
      </form>
    </section>
  );
}
