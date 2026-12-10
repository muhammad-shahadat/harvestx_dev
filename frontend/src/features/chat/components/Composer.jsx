import { useState } from 'react';
import { Send } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';

// The server's limit (conversationValidator MESSAGE_MAX_LENGTH).
export const MESSAGE_MAX_LENGTH = 2000;

/** Message box and send button. Enter sends, Shift+Enter starts a new line. `onSend(text)` is not awaited. */
export default function Composer({ onSend }) {
  const { t } = useTranslation();
  const [text, setText] = useState('');
  const trimmed = text.trim();

  function submit(event) {
    event?.preventDefault();
    if (!trimmed) return;
    onSend(trimmed);
    setText('');
  }

  return (
    <form onSubmit={submit} className="space-y-2">
      <div className="flex items-end gap-2">
        <Textarea
          value={text}
          maxLength={MESSAGE_MAX_LENGTH}
          rows={2}
          className="max-h-40 min-h-11 flex-1 resize-none"
          aria-label={t('chat.messageLabel')}
          placeholder={t('chat.placeholder')}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) submit(e);
          }}
        />
        <Button type="submit" className="size-11 shrink-0" size="icon" disabled={!trimmed} aria-label={t('chat.send')}>
          <Send className="size-5" aria-hidden="true" />
        </Button>
      </div>
      <p className="text-sm text-muted-foreground">{t('chat.maskingNote')}</p>
    </form>
  );
}
