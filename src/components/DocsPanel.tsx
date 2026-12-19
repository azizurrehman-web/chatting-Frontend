import { useEffect, useState } from 'react';
import { BookOpen, RefreshCw } from 'lucide-react';
import { fetchDocsReadme, fetchHealth } from '../lib/api.ts';
import type { HealthResponse } from '../types.ts';

export function DocsPanel() {
  const [readme, setReadme] = useState<string>('');
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const [docText, healthData] = await Promise.all([
        fetchDocsReadme(),
        fetchHealth(),
      ]);
      setReadme(docText);
      setHealth(healthData);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load server info');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  return (
    <div className="flex h-full flex-col bg-white dark:bg-[#111b21]">
      <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4 dark:border-white/10">
        <div className="flex items-center gap-2.5">
          <BookOpen className="h-5 w-5 text-[#008069] dark:text-[#00a884]" />
          <div>
            <h2 className="text-lg font-semibold text-[#111b21] dark:text-[#e9edef]">
              API &amp; Protocol Reference
            </h2>
            <p className="text-xs text-[#667781] dark:text-[#aebac1]">
              Live HM Chat server metadata and README.md
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={load}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-[#54656f] hover:bg-slate-50 dark:border-white/10 dark:text-[#aebac1] dark:hover:bg-white/5"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>Refresh</span>
        </button>
      </div>

      <div className="scrollbar-thin flex-1 overflow-y-auto px-6 py-5">
        {health && (
          <div className="mb-6 grid grid-cols-2 gap-4 border-b border-slate-200 pb-5 sm:grid-cols-4 dark:border-white/10">
            <div>
              <p className="text-xs text-[#667781] dark:text-[#aebac1]">Server</p>
              <p className="mt-1 text-sm font-semibold capitalize text-[#008069] dark:text-[#00a884]">
                {health.status}
              </p>
            </div>
            <div>
              <p className="text-xs text-[#667781] dark:text-[#aebac1]">Online users</p>
              <p className="mt-1 font-mono text-sm font-semibold tabular-nums text-[#111b21] dark:text-[#e9edef]">
                {health.onlineUsers}
              </p>
            </div>
            <div>
              <p className="text-xs text-[#667781] dark:text-[#aebac1]">Rooms</p>
              <p className="mt-1 font-mono text-sm font-semibold tabular-nums text-[#111b21] dark:text-[#e9edef]">
                {health.roomCount}
              </p>
            </div>
            <div>
              <p className="text-xs text-[#667781] dark:text-[#aebac1]">Uptime</p>
              <p className="mt-1 font-mono text-sm font-semibold tabular-nums text-[#111b21] dark:text-[#e9edef]">
                {health.uptimeSec}s
              </p>
            </div>
          </div>
        )}

        {error ? (
          <div className="rounded-lg bg-red-50 p-4 text-sm text-red-700 dark:bg-red-950/40 dark:text-red-300">
            {error}
          </div>
        ) : loading && !readme ? (
          <p className="text-sm text-[#667781] dark:text-[#aebac1]">Loading documentation...</p>
        ) : (
          <pre className="whitespace-pre-wrap break-words font-mono text-xs leading-relaxed text-[#3b4a54] dark:text-[#d1d7db]">
            {readme}
          </pre>
        )}
      </div>
    </div>
  );
}
