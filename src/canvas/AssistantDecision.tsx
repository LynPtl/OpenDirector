import { useState } from "react";
import type { ChatInteraction } from "../backend/chat";
import { useT } from "../i18n/I18nProvider.tsx";

/** An authoritative question emitted by an Agent tool call, not inferred text. */
export function AssistantDecision({
  interaction,
  busy,
  onAnswer,
}: {
  interaction: ChatInteraction;
  busy: boolean;
  onAnswer: (value: { text?: string; optionId?: string }) => void;
}) {
  const t = useT();
  const [text, setText] = useState("");
  const canSubmit = Boolean(text.trim());
  return (
    <section
      className="cw-assistant-decision"
      data-interaction-id={interaction.id}
      role="group"
      aria-label={t("assistant.decision.aria")}
    >
      <strong>{t("assistant.decision.heading")}</strong>
      <p>{interaction.question}</p>
      {interaction.options.length > 0 && (
        <div className="cw-assistant-decision-options">
          {interaction.options.map((option) => (
            <button
              key={option.id}
              type="button"
              disabled={busy}
              onClick={() => onAnswer({ optionId: option.id })}
            >
              <span>{option.label}</span>
              {option.description && <small>{option.description}</small>}
            </button>
          ))}
        </div>
      )}
      {interaction.allowFreeText && (
        <div className="cw-assistant-decision-reply">
          <textarea
            value={text}
            rows={2}
            maxLength={2000}
            placeholder={t("assistant.decision.placeholder")}
            aria-label={t("assistant.decision.placeholder")}
            disabled={busy}
            onChange={(event) => setText(event.target.value)}
          />
          <button
            type="button"
            disabled={busy || !canSubmit}
            onClick={() => onAnswer({ text: text.trim() })}
          >
            {t("assistant.decision.submit")}
          </button>
        </div>
      )}
    </section>
  );
}
