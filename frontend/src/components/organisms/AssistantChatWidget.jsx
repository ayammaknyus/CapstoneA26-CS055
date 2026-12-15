import { useEffect, useRef, useState } from 'react';
import { MessageCircle, Send, Sparkles, X } from 'lucide-react';
import Button from '../atoms/Button.jsx';

export default function AssistantChatWidget({
  title = 'Tanya Asisten',
  subtitle = 'Siap membantu pertanyaan Anda.',
  placeholder = 'Tulis pertanyaan...',
  suggestions = [],
  onAsk,
  buttonLabel = 'Tanya Asisten',
  bottomOffsetClass = 'bottom-5 right-4 sm:right-6',
  panelId = 'assistant-live-chat-panel',
  initialOpen = false,
}) {
  const [open, setOpen] = useState(initialOpen);
  const [question, setQuestion] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [messages, setMessages] = useState([]);
  const listRef = useRef(null);
  const inputRef = useRef(null);
  const launcherRef = useRef(null);

  useEffect(() => {
    if (open) {
      inputRef.current?.focus?.();
    }
  }, [open]);

  useEffect(() => {
    if (open && listRef.current) {
      listRef.current.scrollTop = listRef.current.scrollHeight;
    }
  }, [open, messages, loading]);

  useEffect(() => {
    if (!open) return undefined;
    function handleKeyDown(event) {
      if (event.key === 'Escape') {
        setOpen(false);
        launcherRef.current?.focus?.();
      }
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open]);

  function closeChat() {
    setOpen(false);
    window.setTimeout(() => launcherRef.current?.focus?.(), 0);
  }

  async function sendQuestion(rawText) {
    const clean = String(rawText || '').trim();
    if (!clean || loading || !onAsk) return;

    setError('');
    setQuestion('');
    setMessages((prev) => [...prev, { id: `u-${Date.now()}`, role: 'user', text: clean }]);
    setLoading(true);
    try {
      const result = await onAsk(clean);
      setMessages((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          role: 'assistant',
          text: result?.answer || 'Tidak ada jawaban.',
        },
      ]);
    } catch (err) {
      setError(err?.message || 'Asisten gagal menjawab.');
    } finally {
      setLoading(false);
    }
  }

  function handleSubmit(event) {
    event.preventDefault();
    void sendQuestion(question);
  }

  return (
    <div className={`fixed ${bottomOffsetClass} z-40 flex flex-col items-end gap-3`}>
      {open && (
        <section
          id={panelId}
          role="dialog"
            aria-label={title}
            aria-busy={loading}
          className="w-[min(calc(100vw-2rem),380px)] rounded-2xl border border-[#E7DFD3] bg-white shadow-2xl overflow-hidden flex flex-col max-h-[min(75dvh,520px)]"
        >
          <header className="bg-[#1F1915] text-white px-4 py-3 flex items-start justify-between gap-3 shrink-0">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-[#F3B08E] shrink-0" aria-hidden="true" />
                <h2 className="font-bold text-sm truncate">{title}</h2>
              </div>
              <p className="text-[11px] text-[#E7DFD3] mt-0.5 leading-snug">{subtitle}</p>
            </div>
            <button
              type="button"
              onClick={closeChat}
              aria-label={`Tutup ${title}`}
              className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-lg text-[#E7DFD3] hover:bg-white/10 hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white shrink-0 cursor-pointer"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </header>

          <div
            ref={listRef}
            role="log"
            aria-label="Percakapan dengan asisten"
            aria-live="polite"
            aria-relevant="additions text"
            className="flex-1 min-h-[200px] overflow-y-auto p-3.5 space-y-3 bg-[#FAF7F2]"
          >
            {messages.length === 0 ? (
              <div className="space-y-2.5">
                <div className="rounded-xl bg-white border border-[#E7DFD3] p-3 text-xs text-[#1F1915] leading-relaxed">
                  Halo! Silakan pilih pertanyaan cepat di bawah atau ketik pertanyaan Anda.
                </div>
                {suggestions.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {suggestions.map((item) => (
                      <button
                        key={item}
                        type="button"
                        onClick={() => sendQuestion(item)}
                        className="min-h-[44px] text-left rounded-full border border-[#E7DFD3] bg-white px-3 py-1.5 text-xs text-[#1F1915] hover:border-[#C84B24] hover:text-[#A93B19] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#C84B24] cursor-pointer transition-colors"
                      >
                        {item}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            ) : (
              messages.map((msg) => (
                <div
                  key={msg.id}
                  className={msg.role === 'user' ? 'flex justify-end' : 'flex justify-start'}
                >
                  <div
                    className={
                      msg.role === 'user'
                        ? 'max-w-[85%] rounded-2xl rounded-br-sm bg-[#C84B24] text-white px-3.5 py-2.5 text-sm leading-relaxed'
                        : 'max-w-[92%] rounded-2xl rounded-bl-sm bg-white border border-[#E7DFD3] text-[#1F1915] px-3.5 py-2.5 text-sm leading-relaxed'
                    }
                  >
                    <p className="whitespace-pre-line break-words">{msg.text}</p>
                    {msg.meta && (
                      <p className="mt-1.5 pt-1.5 border-t border-[#F1EAE0] text-[10px] text-[#6B5E54] break-words">
                        {msg.meta}
                      </p>
                    )}
                  </div>
                </div>
              ))
            )}

            {loading && (
              <div className="flex justify-start">
                <div role="status" className="rounded-2xl rounded-bl-sm bg-white border border-[#E7DFD3] px-3.5 py-2 text-xs text-[#6B5E54]">
                  Sedang memproses...
                </div>
              </div>
            )}

            {error && (
              <p role="alert" className="rounded-lg bg-red-50 border border-red-200 px-3 py-2 text-xs text-red-700">
                {error}
              </p>
            )}
          </div>

          <form onSubmit={handleSubmit} className="p-2.5 bg-white border-t border-[#E7DFD3] flex items-center gap-2 shrink-0">
            <input
              ref={inputRef}
              type="text"
              aria-label={title}
              aria-describedby={`${panelId}-input-help`}
              maxLength={1000}
              placeholder={placeholder}
              value={question}
              onChange={(event) => setQuestion(event.target.value)}
              className="min-w-0 flex-1 min-h-[44px] rounded-xl border border-[#E7DFD3] px-3 py-2 text-sm text-[#1F1915] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#C84B24]"
            />
            <span id={`${panelId}-input-help`} className="sr-only">Maksimal 1000 karakter.</span>
            <Button
              type="submit"
              variant="primary"
              size="none"
              aria-label="Kirim pertanyaan"
              disabled={loading || !question.trim()}
              className="px-3.5 shrink-0"
            >
              <Send className="w-4 h-4" aria-hidden="true" />
            </Button>
          </form>
        </section>
      )}

      <button
        ref={launcherRef}
        type="button"
        onClick={() => (open ? closeChat() : setOpen(true))}
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        aria-label={open ? `Tutup ${buttonLabel}` : buttonLabel}
        className="min-h-[48px] inline-flex items-center gap-2 rounded-full bg-[#C84B24] hover:bg-[#A93B19] text-white px-4 py-3 text-sm font-bold shadow-lg hover:shadow-xl transition-all focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#C84B24] cursor-pointer"
      >
        {open ? (
          <X className="w-5 h-5 shrink-0" aria-hidden="true" />
        ) : (
          <MessageCircle className="w-5 h-5 shrink-0" aria-hidden="true" />
        )}
        <span className="hidden sm:inline">{buttonLabel}</span>
      </button>
    </div>
  );
}
