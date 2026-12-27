import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Send, Trash2 } from 'lucide-react';
import { api } from '../lib/api';
import { notifySuccess } from '../lib/notifications';
import type { AssistantMessage } from '../shared/types';
import { ErrorBanner, LoadingRows, PageHeader } from '../components/UiPrimitives';

const QUICK_PROMPTS = [
  'Add 2 cartons of oat milk expiring in 7 days',
  'What items are expiring soon in my fridge?',
  'Add Greek yogurt to my shopping list',
  'Suggest a quick dinner using expiring items',
];

export function AssistantPage({ onInventoryChanged }: { onInventoryChanged: () => void }) {
  const [messages, setMessages] = useState<AssistantMessage[]>([]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const endRef = useRef<HTMLDivElement | null>(null);

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const list = await api.getAssistantMessages();
      setMessages(list);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, sending]);

  const sendMessage = async (text: string) => {
    const trimmed = text.trim();
    if (!trimmed || sending) return;
    setSending(true);
    setError(null);
    setInput('');
    try {
      const res = await api.sendAssistantMessage(trimmed);
      setMessages(res.messages);
      if (res.action_summary) {
        if (res.action_summary.startsWith('Added to Smart Fridge:')) {
          notifySuccess(res.action_summary, 'grocery-added');
        } else if (res.action_summary.startsWith('Added to Shopping List:')) {
          notifySuccess(res.action_summary, 'shopping-item-added');
        }
        onInventoryChanged();
      }
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSending(false);
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    sendMessage(input);
  };

  const handleClear = async () => {
    try {
      const reset = await api.clearAssistantMessages();
      setMessages(reset);
    } catch (err) {
      setError((err as Error).message);
    }
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="AI Kitchen Assistant"
        subtitle="Ask about expiring ingredients or run natural kitchen commands that update your SQLite fridge and shopping list."
        action={
          <button
            type="button"
            onClick={handleClear}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-[#54675B] bg-white border border-[#DCE5DD] hover:bg-[#F4F7F4] rounded-xl cursor-pointer whitespace-nowrap"
          >
            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
            Clear chat
          </button>
        }
      />

      {error ? <ErrorBanner message={error} /> : null}

      <div className="bg-white border border-[#E3EAE4] rounded-2xl flex flex-col h-[560px] overflow-hidden">
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {loading ? (
            <LoadingRows count={4} />
          ) : (
            messages.map((msg) => (
              <div
                key={msg.id}
                className={`flex flex-col ${msg.role === 'user' ? 'items-end' : 'items-start'}`}
              >
                <div
                  className={`max-w-[82%] sm:max-w-[70%] rounded-2xl px-4 py-3 text-sm leading-relaxed ${
                    msg.role === 'user'
                      ? 'bg-[#3D6B53] text-white'
                      : 'bg-[#F3F6F3] text-[#18241D]'
                  }`}
                >
                  {msg.content}
                </div>
                {msg.action_summary ? (
                  <div className="mt-1.5 text-xs font-medium text-[#236943] px-1">
                    Updated: {msg.action_summary}
                  </div>
                ) : null}
              </div>
            ))
          )}
          {sending ? (
            <div className="flex items-start">
              <div className="bg-[#F3F6F3] text-[#54675B] rounded-2xl px-4 py-3 text-sm">
                Checking your kitchen inventory…
              </div>
            </div>
          ) : null}
          <div ref={endRef} />
        </div>

        <div className="px-5 py-3 border-t border-[#EDF2EE] bg-[#FAFCFA] flex flex-wrap gap-2">
          {QUICK_PROMPTS.map((prompt) => (
            <button
              key={prompt}
              type="button"
              disabled={sending}
              onClick={() => sendMessage(prompt)}
              className="px-3 py-1.5 text-xs text-[#2D4437] bg-white border border-[#DCE5DD] hover:bg-[#EEF4EF] rounded-lg transition-colors cursor-pointer disabled:opacity-50"
            >
              {prompt}
            </button>
          ))}
        </div>

        <form onSubmit={handleSubmit} className="p-4 border-t border-[#EDF2EE] flex items-center gap-2.5">
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder='Try "add milk" or "what is expiring soon?"'
            className="flex-1 px-4 py-2.5 text-sm border border-[#DCE5DD] rounded-xl focus:border-[#3D6B53] focus:outline-none"
          />
          <button
            type="submit"
            disabled={sending || !input.trim()}
            className="px-4 py-2.5 text-sm font-semibold text-white bg-[#3D6B53] hover:bg-[#2F5642] rounded-xl inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 whitespace-nowrap"
          >
            <Send className="w-4 h-4" aria-hidden="true" />
            Send
          </button>
        </form>
      </div>
    </div>
  );
}
