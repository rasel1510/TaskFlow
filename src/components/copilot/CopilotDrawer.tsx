'use client';

import { useCallback, useEffect, useRef, useState, type CSSProperties, type FormEvent, type KeyboardEvent } from 'react';
import { ArrowLeft, ArrowUp, ArrowUpRight, Asterisk, Check, ChevronRight, CircleAlert, History, LoaderCircle, Plus, X } from 'lucide-react';
import { Content as SheetPanel } from '@radix-ui/react-dialog';
import { Button } from '@/components/ui/button';
import { Sheet, SheetClose, SheetOverlay, SheetPortal, SheetTitle } from '@/components/ui/sheet';
import { useTaskContext } from '@/context/TaskContext';
import {
  COPILOT_MESSAGE_LIMIT,
  COPILOT_STREAM_TYPE,
  parseDeletionReply,
  readCopilotStream,
  type CopilotEvent,
  type CopilotConversation,
  type CopilotStep,
  type CopilotTask,
  type CopilotTurn,
} from '@/lib/copilot-activity';
import { cn } from '@/lib/utils';
import { emitLiveChange } from '@/lib/liveSync';
import { useCopilotWidth } from './useCopilotWidth';

interface Message {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  error?: boolean;
  steps?: CopilotStep[];
  tasks?: CopilotTask[];
}

interface CopilotDrawerProps {
  accountId: string;
  isOpen: boolean;
  onClose: () => void;
  currentProjectId?: string | null;
  onSelectTask?: (taskId: string) => void;
  onDeleted?: (item: Extract<CopilotEvent, { type: 'deleted' }>['data']) => void;
}

const initialPhase = 'Starting request';
const connectionError = 'FlowAi couldn’t connect. Please try again.';
const markClass = 'grid shrink-0 place-items-center rounded-lg bg-primary/10 text-primary';

async function loadHistory<T>(params: { conversationId?: string; cursor?: string }, signal: AbortSignal) {
  const query = new URLSearchParams(params);
  const response = await fetch('/api/copilot/history?' + query, { cache: 'no-store', signal });
  const body = await response.json();
  if (!response.ok || !body.success) throw new Error(body.message || 'Couldn’t load your conversations.');
  return { data: body.data as T, cursor: (body.meta?.nextCursor ?? null) as string | null };
}

function turnMessages(turns: CopilotTurn[]): Message[] {
  return turns.flatMap(turn => [
    { id: turn.id, role: 'user' as const, content: turn.prompt },
    ...(turn.reply === null ? [] : [{
      id: turn.id + '-reply', role: 'assistant' as const, content: turn.reply,
      error: turn.error, steps: turn.steps, tasks: turn.createdTasks,
    }]),
  ]);
}

function StepRows({ steps }: { steps: CopilotStep[] }) {
  return (
    <ol className="ml-2 flex flex-col gap-2 border-l border-border pl-3 text-xs text-muted-foreground">
      {steps.map(step => (
        <li key={step.id} className="flex min-h-5 items-center gap-2">
          {step.status === 'running' && <LoaderCircle className="size-3.5 shrink-0 text-primary motion-safe:animate-spin" aria-hidden />}
          {step.status === 'success' && <Check className="size-3.5 shrink-0" aria-hidden />}
          {step.status === 'error' && <CircleAlert className="size-3.5 shrink-0 text-destructive" aria-hidden />}
          <span>{step.label}</span>
          <span className="sr-only">{step.status === 'error' ? 'Failed' : step.status === 'success' ? 'Complete' : 'In progress'}</span>
        </li>
      ))}
    </ol>
  );
}

function TaskResults({ tasks, onSelect }: { tasks: CopilotTask[]; onSelect?: (id: string) => void }) {
  return (
    <ul aria-label="Created tasks" className="divide-y divide-border overflow-hidden rounded-xl border border-border">
      {tasks.map(task => (
        <li key={task.id}>
          <div className="flex items-center gap-3 px-3 py-2.5">
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium" title={task.title}>{task.title}</p>
              {(task.taskNumber || task.projectName || task.dueDate) && (
                <p className="mt-0.5 truncate text-xs text-muted-foreground">
                  {[task.taskNumber, task.projectName, task.dueDate?.split('T')[0]].filter(Boolean).join(' · ')}
                </p>
              )}
            </div>
            {task.priority && <span className="shrink-0 text-xs capitalize text-muted-foreground">{task.priority}</span>}
            {onSelect && (
              <Button type="button" variant="ghost" size="icon-sm" onClick={() => onSelect(task.id)} aria-label={'Open task ' + task.title}>
                <ArrowUpRight aria-hidden />
              </Button>
            )}
          </div>
        </li>
      ))}
    </ul>
  );
}

export default function CopilotDrawer({ accountId, isOpen, onClose, currentProjectId, onSelectTask, onDeleted }: CopilotDrawerProps) {
  const { refreshTasks } = useTaskContext();
  const { panelRef, handle, width } = useCopilotWidth(accountId);
  const [messages, setMessages] = useState<Message[]>([]);
  const [conversations, setConversations] = useState<CopilotConversation[]>([]);
  const [active, setActive] = useState<CopilotConversation | null>(null);
  const [firstName, setFirstName] = useState('');
  const [showHistory, setShowHistory] = useState(false);
  const [historyLoaded, setHistoryLoaded] = useState(false);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState('');
  const [listCursor, setListCursor] = useState<string | null>(null);
  const [turnCursor, setTurnCursor] = useState<string | null>(null);
  const [input, setInput] = useState('');
  const [deletion, setDeletion] = useState<Extract<CopilotEvent, { type: 'confirmDeletion' }>['data'] | null>(null);
  const [phase, setPhase] = useState<string | null>(null);
  const [steps, setSteps] = useState<CopilotStep[]>([]);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const threadRef = useRef<HTMLDivElement>(null);
  const returnFocus = useRef<HTMLElement | null>(null);
  const request = useRef<AbortController | null>(null);
  const historyRequest = useRef<AbortController | null>(null);
  const followThread = useRef(true);
  const nextMessageId = useRef(0);
  const busy = phase !== null;

  useEffect(() => () => {
    request.current?.abort();
    historyRequest.current?.abort();
  }, []);

  useEffect(() => {
    const thread = threadRef.current;
    if (isOpen && followThread.current && thread) thread.scrollTop = thread.scrollHeight;
  }, [isOpen, messages, phase, steps, showHistory]);

  const readConversations = useCallback(async (cursor?: string) => {
    if (historyRequest.current || request.current) return;
    const controller = new AbortController();
    historyRequest.current = controller;
    setHistoryError('');
    setHistoryLoading(true);

    try {
      const page = await loadHistory<{ conversations: CopilotConversation[]; firstName: string }>(cursor ? { cursor } : {}, controller.signal);
      setConversations(previous => cursor
        ? [...new Map([...previous, ...page.data.conversations].map(item => [item.id, item])).values()]
        : page.data.conversations);
      setFirstName(page.data.firstName);
      setListCursor(page.cursor);

      if (!cursor && page.data.conversations.length) {
        const latest = await loadHistory<{ conversation: CopilotConversation; turns: CopilotTurn[] }>(
          { conversationId: page.data.conversations[0].id }, controller.signal,
        );
        setActive(latest.data.conversation);
        followThread.current = true;
        setMessages(turnMessages(latest.data.turns));
        setTurnCursor(latest.cursor);
      }
      setHistoryLoaded(true);
    } catch {
      if (!controller.signal.aborted) setHistoryError('Couldn’t load your FlowAi history.');
    } finally {
      historyRequest.current = null;
      if (!controller.signal.aborted) setHistoryLoading(false);
    }
  }, []);

  useEffect(() => {
    if (isOpen && accountId && !historyLoaded && !historyError) void readConversations();
  }, [accountId, historyError, historyLoaded, isOpen, readConversations]);

  async function openConversation(conversationId: string, cursor?: string) {
    if (request.current || historyRequest.current) return;
    const controller = new AbortController();
    historyRequest.current = controller;
    setHistoryLoading(true);
    setHistoryError('');
    try {
      const page = await loadHistory<{ conversation: CopilotConversation; turns: CopilotTurn[] }>(
        { conversationId, ...(cursor ? { cursor } : {}) }, controller.signal,
      );
      const next = turnMessages(page.data.turns);
      followThread.current = !cursor;
      setMessages(previous => cursor ? [...next, ...previous] : next);
      setActive(page.data.conversation);
      if (!cursor) setDeletion(null);
      setTurnCursor(page.cursor);
      setShowHistory(false);
      if (!cursor) setInput('');
    } catch {
      if (!controller.signal.aborted) setHistoryError('Couldn’t open this conversation. Please try again.');
    } finally {
      historyRequest.current = null;
      if (!controller.signal.aborted) setHistoryLoading(false);
    }
  }

  async function send() {
    const query = input.trim();
    if (!query || request.current || historyRequest.current) return;

    const token = parseDeletionReply(query) ? deletion?.token : undefined;
    const controller = new AbortController();
    request.current = controller;
    const id = String(++nextMessageId.current);
    const conversation: Message[] = [...messages, { id, role: 'user', content: query }];
    const activity: CopilotStep[] = [];
    let reply: Extract<CopilotEvent, { type: 'result' }>['data'] | undefined;
    let changedTasks = false;

    followThread.current = true;
    setMessages(conversation);
    setInput('');
    setDeletion(null);
    setSteps([]);
    setPhase(initialPhase);
    inputRef.current?.focus();

    try {
      const response = await fetch('/api/copilot', {
        method: 'POST',
        signal: controller.signal,
        headers: { 'Content-Type': 'application/json', Accept: COPILOT_STREAM_TYPE },
        body: JSON.stringify({
          messages: [{ role: 'user', content: query }],
          currentProjectId: currentProjectId ?? null,
          saveHistory: true,
          conversationId: active?.id,
          deletionToken: token,
        }),
      });

      if (!response.ok) {
        const body = await response.json().catch(() => null);
        throw new Error(body?.message || connectionError);
      }

      if (!response.body || !response.headers.get('content-type')?.includes(COPILOT_STREAM_TYPE)) {
        throw new Error(connectionError);
      }

      await readCopilotStream(response.body, event => {
        switch (event.type) {
          case 'conversation':
            setActive(event.data);
            setConversations(previous => [event.data, ...previous.filter(item => item.id !== event.data.id)]);
            break;
          case 'confirmDeletion':
            setDeletion(event.data);
            break;
          case 'deleted':
            changedTasks = true;
            emitLiveChange('projects');
            emitLiveChange('notifications');
            emitLiveChange('suite');
            onDeleted?.(event.data);
            break;
          case 'phase':
            setPhase(event.label);
            break;
          case 'tool':
            activity[event.step.id] = event.step;
            changedTasks ||= Boolean(event.step.changedTasks);
            if (event.step.changedProjects) emitLiveChange('projects');
            setSteps([...activity]);
            break;
          case 'result':
            reply = event.data;
            break;
          case 'error':
            throw new Error(event.message);
        }
      });

      if (!reply) throw new Error(connectionError);
      const { reply: answer, createdTasks } = reply;
      setMessages(previous => [...previous, {
        id: id + '-reply',
        role: 'assistant',
        content: answer || 'FlowAi finished without a written response.',
        steps: activity,
        tasks: createdTasks,
      }]);
    } catch (error) {
      if (!controller.signal.aborted) {
        setMessages(previous => [...previous, {
          id: id + '-error',
          role: 'assistant',
          content: error instanceof Error && error.name === 'Error' ? error.message : connectionError,
          error: true,
          steps: activity.map(step => step.status === 'running' ? { ...step, status: 'error' } : step),
        }]);
      }
    } finally {
      request.current = null;
      if (!controller.signal.aborted) {
        setPhase(null);
        setSteps([]);
        if (changedTasks || reply?.createdTasks.length) void refreshTasks().catch(() => {});
      }
    }
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void send();
  }

  function handleKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      event.currentTarget.form?.requestSubmit();
    }
  }

  const runningStep = steps.find(step => step.status === 'running');
  const selectTask = onSelectTask && ((id: string) => {
    onSelectTask(id);
    onClose();
  });

  return (
    <Sheet open={isOpen} onOpenChange={open => { if (!open) onClose(); }}>
      <SheetPortal>
        <SheetOverlay className="bg-black/25 motion-reduce:animate-none" />
        <SheetPanel
          ref={panelRef}
          style={{ '--flowai-width': width + 'px' } as CSSProperties}
          aria-describedby={undefined}
          onOpenAutoFocus={event => {
            event.preventDefault();
            returnFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
            followThread.current = true;
            inputRef.current?.focus({ preventScroll: true });
            const thread = threadRef.current;
            if (thread) thread.scrollTop = thread.scrollHeight;
          }}
          onCloseAutoFocus={event => {
            event.preventDefault();
            returnFocus.current?.focus({ preventScroll: true });
          }}
          className="fixed inset-y-0 right-0 z-50 flex w-full flex-col overflow-hidden border-border bg-card text-card-foreground shadow-2xl outline-none transition-none sm:inset-y-3 sm:right-3 sm:w-[min(var(--flowai-width),calc(100vw_-_1.5rem))] sm:rounded-2xl sm:border motion-safe:data-[state=open]:animate-in motion-safe:data-[state=open]:fade-in-0 motion-safe:data-[state=open]:slide-in-from-right-4 duration-150"
        >
          <div {...handle} title="Drag to resize FlowAi" className="group absolute inset-y-4 left-0 z-10 hidden w-3 touch-none cursor-ew-resize select-none items-center justify-start rounded-r-lg focus-visible:outline-2 focus-visible:outline-inset focus-visible:outline-ring sm:flex">
            <span className="ml-0.5 h-7 w-0.5 rounded-full bg-border group-hover:bg-primary/60 group-focus-visible:bg-primary" aria-hidden />
          </div>
          <header className="flex shrink-0 items-center gap-3 border-b border-border/75 px-4 py-3 sm:px-5">
            <div className={cn(markClass, 'size-8')}><Asterisk className="size-5" aria-hidden /></div>
            <SheetTitle className="flex-1 text-sm tracking-tight">FlowAi</SheetTitle>
            <Button type="button" variant="ghost" size="icon-sm" aria-label={showHistory ? 'Back to conversation' : 'Chat history'} aria-pressed={showHistory} disabled={busy} onClick={() => {
              followThread.current = true;
              setShowHistory(value => !value);
            }}>
              {showHistory ? <ArrowLeft aria-hidden /> : <History aria-hidden />}
            </Button>
            {(messages.length > 0 || showHistory) && (
              <Button
                type="button"
                size="sm"
                variant="ghost"
                disabled={busy || historyLoading}
                onClick={() => {
                  setShowHistory(false);
                  setActive(null);
                  setTurnCursor(null);
                  setDeletion(null);
                  setMessages([]);
                  setInput('');
                  inputRef.current?.focus({ preventScroll: true });
                }}
              >
                <Plus aria-hidden />
                New chat
              </Button>
            )}
            <SheetClose asChild>
              <Button type="button" size="icon-sm" variant="ghost" aria-label="Close FlowAi"><X aria-hidden /></Button>
            </SheetClose>
          </header>

          {historyError && (
            <div role="alert" className="flex items-center justify-between gap-2 border-b border-border px-4 py-2 text-xs text-destructive">
              <span>{historyError}</span>
              {!historyLoaded && <Button type="button" variant="ghost" size="sm" onClick={() => void readConversations()}>Retry</Button>}
            </div>
          )}

          {showHistory ? (
            <section aria-label="Chat history" className="min-h-0 flex-1 overflow-y-auto px-4 py-5 sm:px-6">
              <h2 className="mb-3 text-sm font-semibold">Your conversations</h2>
              <ul className="flex flex-col gap-1">
                {conversations.map(item => (
                  <li key={item.id}>
                    <Button type="button" variant={item.id === active?.id ? 'secondary' : 'ghost'} disabled={historyLoading}
                      onClick={() => void openConversation(item.id)} className="h-auto w-full justify-between gap-3 px-2 py-2.5 text-left">
                      <span className="min-w-0 truncate" title={item.title}>{item.title}</span>
                      <time dateTime={item.updatedAt} className="shrink-0 text-xs font-normal text-muted-foreground">{new Date(item.updatedAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}</time>
                    </Button>
                  </li>
                ))}
              </ul>
              {historyLoading && <p role="status" className="py-3 text-sm text-muted-foreground">Loading conversations…</p>}
              {!historyLoading && !conversations.length && !historyError && <p className="py-3 text-sm text-muted-foreground">No conversations yet.</p>}
              {listCursor && <Button type="button" variant="ghost" size="sm" disabled={historyLoading} onClick={() => void readConversations(listCursor)}>Load more conversations</Button>}
            </section>
          ) : (
            <>

          <div
            ref={threadRef}
            data-lenis-prevent
            onScroll={event => {
              const { scrollHeight, scrollTop, clientHeight } = event.currentTarget;
              followThread.current = scrollHeight - scrollTop - clientHeight < 72;
            }}
            className="flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain px-4 py-5 sm:px-6 sm:py-6"
          >
            {historyLoading && !historyLoaded && <p role="status" className="text-sm text-muted-foreground">Loading conversation…</p>}
            {turnCursor && active && (
              <Button type="button" variant="ghost" size="sm" className="mb-3 self-center" disabled={historyLoading || busy}
                onClick={() => void openConversation(active.id, turnCursor)}>Load older messages</Button>
            )}
            {messages.length === 0 ? (
              <div className="flex flex-1 flex-col items-center justify-center gap-3 pb-5 text-center">
                <div className={cn(markClass, 'size-12 rounded-2xl')}><Asterisk className="size-7" aria-hidden /></div>
                <p className="text-sm font-medium text-muted-foreground">{firstName ? 'Welcome, ' + firstName : 'Start a conversation'}</p>
              </div>
            ) : (
              <div role="log" aria-label="Conversation" className="flex flex-col gap-5">
                {messages.map(message => message.role === 'user' ? (
                  <div key={message.id} className="max-w-[88%] self-end whitespace-pre-wrap [overflow-wrap:anywhere] rounded-2xl rounded-br-md bg-muted px-3.5 py-2.5 text-sm leading-6">
                    {message.content}
                  </div>
                ) : (
                  <article key={message.id} aria-label="FlowAi response" className="flex items-start gap-2.5">
                    <div className={cn(markClass, 'size-7')}><Asterisk className="size-4" aria-hidden /></div>
                    <div className="flex min-w-0 flex-1 flex-col gap-2.5 pt-0.5">
                      {Boolean(message.steps?.length) && (
                        <details className="group" open={deletion !== null && messages.at(-1)?.id === message.id ? true : undefined}>
                          <summary className="flex w-fit cursor-pointer list-none items-center gap-1 rounded text-xs font-medium text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring [&::-webkit-details-marker]:hidden">
                            <ChevronRight className="size-3.5 group-open:rotate-90 motion-safe:transition-transform" aria-hidden />
                            Workspace activity
                          </summary>
                          <div className="mt-2"><StepRows steps={message.steps ?? []} /></div>
                        </details>
                      )}
                      <p className={cn('whitespace-pre-wrap [overflow-wrap:anywhere] text-sm leading-6', message.error && 'text-destructive')}>
                        {message.content}
                      </p>
                      {Boolean(message.tasks?.length) && <TaskResults tasks={message.tasks ?? []} onSelect={selectTask} />}
                    </div>
                  </article>
                ))}
              </div>
            )}

            {busy && (
              <div className="mt-5 flex items-start gap-2.5">
                <div className={cn(markClass, 'size-7')}><Asterisk className="size-4" aria-hidden /></div>
                <div className="flex min-w-0 flex-1 flex-col gap-2 pt-1">
                  <p role="status" className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
                    {!runningStep && <LoaderCircle className="size-3.5 shrink-0 text-primary motion-safe:animate-spin" aria-hidden />}
                    {runningStep ? 'Working in the workspace' : phase}
                    {runningStep && <span className="sr-only">{runningStep.label}</span>}
                  </p>
                  {steps.length > 0 && <StepRows steps={steps} />}
                </div>
              </div>
            )}
          </div>

          <footer className="shrink-0 px-3 pt-2 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-5 sm:pb-5">
            {deletion && !busy && (
              <section aria-label="Review permanent deletion" className="mb-3 rounded-xl border border-destructive/25 p-3">
                <p className="text-sm font-medium [overflow-wrap:anywhere]">{deletion.name}</p>
                {deletion.kind === 'project' ? (
                  <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                    This permanently deletes the project, all its tasks{deletion.taskCount != null ? ` (${deletion.taskCount})` : ''} including tasks created by others, and related records such as comments, sprints, time entries, deals, proposals, and shared links. This cannot be undone.
                  </p>
                ) : (
                  <p className="mt-1 text-xs text-muted-foreground">This task will be permanently deleted.</p>
                )}
                <p className="mt-2 text-xs text-muted-foreground">Reply <strong>“yes, delete it”</strong> to confirm or <strong>“cancel”</strong> to keep it.</p>
              </section>
            )}
            <form onSubmit={handleSubmit} className="flex items-end gap-2 rounded-2xl border border-input p-2 shadow-xs focus-within:border-ring/60 focus-within:ring-2 focus-within:ring-ring/15">
              <textarea
                ref={inputRef}
                data-lenis-prevent
                aria-label="Message FlowAi"
                rows={1}
                maxLength={COPILOT_MESSAGE_LIMIT}
                value={input}
                onChange={event => setInput(event.target.value)}
                onKeyDown={handleKeyDown}
                placeholder="Message FlowAi"
                className="min-h-9 min-w-0 flex-1 resize-none overflow-y-auto bg-transparent px-2 py-2 text-base leading-5 outline-none placeholder:text-muted-foreground sm:text-sm [field-sizing:content] max-h-36"
              />
              <Button type="submit" size="icon-sm" className="mb-0.5 shrink-0 rounded-xl text-[var(--primary-foreground)]" disabled={busy || historyLoading || !input.trim()} aria-label="Send message">
                <ArrowUp aria-hidden />
              </Button>
            </form>
          </footer>
            </>
          )}
        </SheetPanel>
      </SheetPortal>
    </Sheet>
  );
}
