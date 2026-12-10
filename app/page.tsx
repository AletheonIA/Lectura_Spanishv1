"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { EXAMPLE_TEXT } from './example-text';
import { WordLearningCard } from './word-learning-card';
import { LatestRequest } from './latest-request';
import { useReaderSelection } from './use-reader-selection';
import { useSpanTranslation } from './use-span-translation';
import { extractPdfText, pdfImportError, MAX_PDF_BYTES } from './pdf-import';
import { detailCacheKey, selectionCacheKey } from "./selection-context";
import { preparePassage, type PassageProgress } from './passage-translation';
import type { Paragraph, SelectionRange, Translation, WordResult } from "./types";
const EMPTY_PASSAGE: PassageProgress = { completed: 0, total: 0, chunks: [], error: '', pending: true };
import {
  normalizeSelectionRange,
  selectionLimitError,
  splitParagraphs,
  tokenizeWithOffsets,
  spanishWordPattern as WORD_PATTERN,
} from "./selection.mjs";
type TokenPart = {
  token: string;
  start: number;
  end: number;
  isWord: boolean;
};
const SAMPLE = EXAMPLE_TEXT;
export default function Home() {
  const [text, setText] = useState(SAMPLE),
    [draft, setDraft] = useState(""),
    [name, setName] = useState("El mensaje en la botella"),
    [showImport, setShowImport] = useState(false),
    [selection, setSelection] = useState(""),
    [loading, setLoading] = useState(false),
    [error, setError] = useState(""),
    [pdfBusy, setPdfBusy] = useState(false),
    [copied, setCopied] = useState(false),
    [translationOpen, setTranslationOpen] = useState(true);
  const readerRef = useRef<HTMLDivElement>(null);
  const lastHandledSelection = useRef("");
  const documentRequestId = useRef(0);
  const documentEdits = useRef(0);
  const [importError, setImportError] = useState('');
  const [copyError, setCopyError] = useState('');
  const activeSelectionKey = useRef("");
  const detailCacheRef = useRef(new Map<string, WordResult>());
  const selectionRequests = useRef(new LatestRequest());
  const passageRequests = useRef(new LatestRequest());
  const [prepared, setPrepared] = useState<{ source: string; progress: PassageProgress } | null>(null);
  const [passageAttempt, setPassageAttempt] = useState(0);
  const detailRequests = useRef(new Map<string, symbol>());
  const [selectionRange, setSelectionRange] = useState<SelectionRange | null>(
    null,
  );
  const [details, setDetails] = useState<Record<string, WordResult>>({});
  const [detailLoading, setDetailLoading] = useState<Record<string, boolean>>({});
  const [detailErrors, setDetailErrors] = useState<Record<string, string>>({});
  const [result, setResult] = useState<Translation>({ full: "", words: [] });
  const [documentId, setDocumentId] = useState<string | null>(null);
  const [savedPosition, setSavedPosition] = useState(0);
  const [storageReady, setStorageReady] = useState(false);
  const [dictionary, setDictionary] = useState<{ source: string; forms: number; coverage: number | null; missing: number; error: string } | null>(null);
  const paragraphs = useMemo<Paragraph[]>(() => splitParagraphs(text), [text]);
  const paragraphTokens = useMemo(() => paragraphs.map(paragraph => tokenizeWithOffsets(paragraph)), [paragraphs]);
  const { consumeSelectionClick } = useReaderSelection(readerRef, handleRangeSelection);
  const importCloseRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!showImport) return;
    importCloseRef.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => { if (event.key === "Escape" && !pdfBusy) setShowImport(false); };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [showImport, pdfBusy]);
  useEffect(() => {
    let current = true;
    const edits = documentEdits.current;
    void fetch("/api/reader", { signal: AbortSignal.timeout(10_000) }).then(async response => {
      if (!response.ok) return;
      const payload = await response.json() as { documents?: Array<{ id: string; name: string; position: number }> };
      const latest = payload.documents?.[0];
      if (latest) {
        const detail = await fetch(`/api/reader?id=${encodeURIComponent(latest.id)}`, { signal: AbortSignal.timeout(10_000) });
        if (detail.ok) {
          const saved = await detail.json() as { document?: { id: string; name: string; content: string; position: number } };
          if (current && edits === documentEdits.current && saved.document) { setDocumentId(saved.document.id); setName(saved.document.name); setText(saved.document.content); setSavedPosition(saved.document.position); }
        }
      }
    }).catch(() => {}).finally(() => { if (current) setStorageReady(true); });
    return () => { current = false; };
  }, []);
  const saveDocument = async (nextText: string, nextName: string) => {
    const version = documentEdits.current;
    try {
      const response = await fetch("/api/reader", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ id: documentId ?? undefined, name: nextName, content: nextText, position: readerRef.current?.scrollTop ?? 0 }) });
      if (response.ok) {
        const saved = await response.json() as { id: string };
        if (version === documentEdits.current) setDocumentId(saved.id);
      }
    } catch { /* Offline reading remains available; persistence retries on the next change. */ }
  };
  useEffect(() => { if (storageReady) void saveDocument(text, name); }, [text, name, storageReady]);
  useEffect(() => {
    const reader = readerRef.current;
    if (!reader || !documentId) return;
    reader.scrollTop = savedPosition;
    const savePosition = () => { void fetch("/api/reader", { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ id: documentId, position: Math.max(0, Math.floor(reader.scrollTop)) }) }); };
    reader.addEventListener("scroll", savePosition, { passive: true });
    return () => reader.removeEventListener("scroll", savePosition);
  }, [documentId, savedPosition]);
  useEffect(() => {
    ++documentRequestId.current;
    detailCacheRef.current.clear();
    detailRequests.current.clear();
    setDetails({});
    setDetailLoading({});
    setDetailErrors({});
    setSelection('');
    setSelectionRange(null);
    setResult({ full: '', words: [] });
    setLoading(false);
    setError('');
    lastHandledSelection.current = '';
    const requests = selectionRequests.current;
    requests.invalidate();
    return () => requests.invalidate();
  }, [text]);

  useEffect(() => {
    if (!storageReady) return;
    const requests = passageRequests.current;
    const active = requests.begin();
    void preparePassage(text, active.signal, progress => {
      if (active.isCurrent()) setPrepared({ source: text, progress });
    });
    return () => requests.invalidate();
  }, [text, storageReady, passageAttempt]);

  useEffect(() => {
    if (!storageReady) return;
    const controller = new AbortController();
    let busy = false, observed = false;
    const check = async () => {
      if (busy) return;
      busy = true;
      try {
        const [status, coverage] = await Promise.all([
          fetch('/api/dictionary', { signal: controller.signal }),
          fetch('/api/dictionary', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text, observe: !observed }), signal: controller.signal }),
        ]);
        const inventory = await status.json() as { forms?: number; error?: string };
        const reading = await coverage.json() as { tokenCoverage?: number | null; missingForms?: number; error?: string };
        if (!status.ok || !coverage.ok) throw new Error(inventory.error || reading.error || 'Dictionary unavailable.');
        observed = true;
        if (!controller.signal.aborted) setDictionary({ source: text, forms: inventory.forms ?? 0, coverage: reading.tokenCoverage ?? null, missing: reading.missingForms ?? 0, error: '' });
      } catch (error) {
        if (!controller.signal.aborted) setDictionary({ source: text, forms: 0, coverage: null, missing: 0, error: error instanceof Error ? error.message : 'Dictionary unavailable.' });
      } finally { busy = false; }
    };
    void check();
    const timer = setInterval(() => void check(), 30_000);
    return () => { controller.abort(); clearInterval(timer); };
  }, [text, storageReady]);

  const passage = prepared?.source === text ? prepared.progress : EMPTY_PASSAGE;
  const multiwordSelection = (selection.match(WORD_PATTERN)?.length ?? 0) > 1;
  const span = useSpanTranslation(text, selection, selectionRange, passage, multiwordSelection && !error);
  const displayedResult = multiwordSelection ? span.result ?? { full: '', words: [] } : result;
  const displayLoading = multiwordSelection ? !error && span.loading : loading;
  const displayError = error || (multiwordSelection ? span.error : '');

  function requestTranslation(
    selected: string,
    range: SelectionRange | null = null,
    requestId = documentRequestId.current,
  ) {
    const clean = selected.trim().replace(/^[«“"']+|[»”"']+$/g, "");
    if (!clean || !/\p{L}/u.test(clean)) return;
    const activeRequest = selectionRequests.current.begin();
    setCopied(false);
    setCopyError('');
    const matches = [...clean.matchAll(WORD_PATTERN)];
    const limited = clean;
    setSelection(limited);
    setSelectionRange(range ? normalizeSelectionRange(text, range.start, range.end)?.range ?? range : null);
    setTranslationOpen(true);
    const limitError = selectionLimitError(clean);
    if (limitError) {
      setResult({ full: '', words: [] });
      setLoading(false);
      setError(limitError);
      return;
    }
    setError("");
    setLoading(true);
    const isWord = matches.length === 1;
    const context = limited;
    if (documentId) void fetch("/api/reader", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ id: documentId, selection: clean, kind: isWord ? "word_lookup" : "context_translation", payload: { range } }) });
    // The span hook reuses prepared/context-cached data before resolving an
    // unsupported span. Word clicks always use the dictionary.
    if (!isWord) { setLoading(false); return; }
    const key = selectionCacheKey(limited, context);
    activeSelectionKey.current = key;

    const run = async () => {
      if (
        requestId !== documentRequestId.current ||
        !activeRequest.isCurrent() ||
        activeSelectionKey.current !== key
      ) {
        return;
      }
      try {
        const response = await fetch("/api/translate", {
          method: "POST",
          signal: activeRequest.signal,
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ text: limited, context, mode: "selection" }),
        });
        const payload = (await response.json()) as Translation & { error?: string };
        if (!response.ok || !payload.full || !Array.isArray(payload.words)) {
          throw new Error(payload.error || "Translation request failed.");
        }
        if (
          requestId !== documentRequestId.current ||
          !activeRequest.isCurrent() ||
          activeSelectionKey.current !== key
        ) {
          return;
        }
        setResult(payload);
        setLoading(false);
        setError("");
      } catch (error) {
        if (
          requestId !== documentRequestId.current ||
          !activeRequest.isCurrent() ||
          activeSelectionKey.current !== key
        ) {
          return;
        }
        setLoading(false);
        setError(error instanceof Error ? error.message : "I couldn’t translate this selection. Please try again.");
      }
    };

    void run();
  }

  function translate(selected: string, range: SelectionRange | null = null) {
    void requestTranslation(selected, range);
  }

  function showPassage() {
    selectionRequests.current.invalidate();
    lastHandledSelection.current = '';
    setSelection(''); setSelectionRange(null); setError(''); setLoading(false);
    window.getSelection()?.removeAllRanges();
  }

  async function loadDetails(source: string) {
    const key = detailCacheKey(selection, source, text);
    const stillSelected = selectionRequests.current.snapshot();
    const requestToken = Symbol(key);
    detailRequests.current.set(key, requestToken);
    const current = () => stillSelected() && detailRequests.current.get(key) === requestToken;
    setDetailErrors(previous => ({ ...previous, [key]: '' }));
    const cached = detailCacheRef.current.get(key);
    if (cached) {
      setDetails((current) => ({ ...current, [key]: cached }));
      return;
    }
    setDetailLoading((current) => ({ ...current, [key]: true }));
    try {
      const response = await fetch("/api/translate", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          text: source,
          context: source,
          mode: "details",
        }),
      });
      const payload = (await response.json()) as Translation & { error?: string };
      if (!current()) return;
      if (!response.ok || !payload.words?.length) throw new Error(payload.error || 'No dictionary grammar is available for this word yet.');
      // Keep contextual token translation intact. Literal alternatives belong in their own cards.
      const detail = { source, translation: '', literalDetails: payload.words };
      detailCacheRef.current.set(key, detail);
      setDetails((current) => ({ ...current, [key]: detail }));
    } catch (error) {
      if (current()) setDetailErrors(previous => ({ ...previous, [key]: error instanceof Error ? error.message : 'Could not load grammar details.' }));
    } finally {
      if (detailRequests.current.get(key) === requestToken) setDetailLoading((current) => ({ ...current, [key]: false }));
    }
  }
  function handleRangeSelection(offsets: SelectionRange) {
    const selected = normalizeSelectionRange(text, offsets.start, offsets.end);
    if (!selected) return false;
    const selectionKey = `${selected.text}:${selected.range.start}:${selected.range.end}`;
    if (selectionKey === lastHandledSelection.current) return true;
    lastHandledSelection.current = selectionKey;
    translate(selected.text, selected.range);
    return true;
  }
  async function loadPdf(file: File) {
    if (file.size > MAX_PDF_BYTES) { setImportError(`This PDF is too large. Lectura supports files up to ${Math.round(MAX_PDF_BYTES / 1024 / 1024)} MB.`); return; }
    setPdfBusy(true);
    setImportError('');
    let task: { destroy(): Promise<void> } | undefined;
    try {
      const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
      pdfjs.GlobalWorkerOptions.workerSrc = new URL(
        "pdfjs-dist/legacy/build/pdf.worker.min.mjs",
        import.meta.url,
      ).toString();
      const loadingTask = pdfjs.getDocument({
        data: new Uint8Array(await file.arrayBuffer()),
      });
      task = loadingTask;
      const extracted = await extractPdfText(await loadingTask.promise);
      documentEdits.current++;
      setError('');
      setText(extracted);
      setName(file.name.replace(/\.pdf$/i, ""));
      setSelection("");
      setSelectionRange(null);
      setLoading(false);
      setResult({ full: "", words: [] });
      lastHandledSelection.current = "";
      setShowImport(false);
    } catch (error) {
      setImportError(pdfImportError(error));
    } finally {
      await task?.destroy().catch(() => {});
      setPdfBusy(false);
    }
  }
  function usePastedText() {
    if (!draft.trim()) return;
    const nextText = draft.trim();
    documentEdits.current++;
    setError('');
    setText(nextText);
    setName("Pasted Spanish text");
    setSelection("");
    setSelectionRange(null);
    setLoading(false);
    setResult({ full: "", words: [] });
    lastHandledSelection.current = "";
    setShowImport(false);
  }
  return (
    <main>
      <header className="topbar">
        <div className="brand">
          <span className="brandMark">L</span>
          <span>Lectura</span>
        </div>
        <div className="headerActions">
          <span className="level">
            <i /> Spanish · Learning mode
          </span>
          <button className="importButton" onClick={() => { setImportError(''); setShowImport(true); }}>
            + Add text or PDF
          </button>
        </div>
      </header>
      <div
        className={`workspace ${translationOpen ? "" : "translationCollapsed"}`}
      >
        <section className="readerPane">
          <div className="documentHeader">
            <div>
              <p className="eyebrow">NOW READING</p>
              <h1>{name}</h1>
            </div>
            <div className="hint">
              <span>↖</span> Select any word or phrase
            </div>
          </div>
          <div
            className="reader"
            ref={readerRef}
            tabIndex={0}
            aria-label="Spanish reading text"
          >
            {paragraphs.map((p, pi) => (
              <p key={pi} data-start={p.start} data-end={p.start + p.text.length}>
                 {paragraphTokens[pi].map((part: TokenPart, i: number) =>
                  part.isWord ? (
                    <span
                      className="word"
                      key={i}
                      data-start={part.start}
                      data-end={part.end}
                      onClick={(e) => {
                        e.stopPropagation();
                        // A drag selection's mouseup is followed by a click. Keep the passage.
                        if (consumeSelectionClick()) return;
                        const range = {
                          start: Number(e.currentTarget.dataset.start),
                          end: Number(e.currentTarget.dataset.end),
                        };
                        lastHandledSelection.current = `${part.token}:${range.start}:${range.end}`;
                        translate(part.token, range);
                      }}
                    >
                      {part.token}
                    </span>
                  ) : (
                    <span key={i} data-start={part.start} data-end={part.end}>
                      {part.token}
                    </span>
                  ),
                )}
              </p>
            ))}
          </div>
          <p className="privacy">
             PDF text is extracted locally in your browser. Passage text is sent
             in bounded sections to prepare contextual translation with the configured
             provider. Individual word lookups use the standalone dictionary.
          </p>
          <p className="privacy" role="status">
            {dictionary?.source !== text ? 'Checking word dictionary…' : dictionary.error ? dictionary.error
              : `Dictionary connected · ${dictionary.forms.toLocaleString()} word forms · ${dictionary.coverage === null ? 'No vocabulary to check' : `${(dictionary.coverage * 100).toFixed(1)}% of this reading covered`}${dictionary.missing ? ` · ${dictionary.missing} forms awaiting dictionary coverage` : ''}`}
          </p>
        </section>
        <aside
          className={`translationPane ${translationOpen ? "" : "collapsed"}`}
          id="translation-pane"
        >
          {translationOpen ? (
            <>
              <div className="translationHeader">
                <p className="eyebrow">TRANSLATION</p>
                <button
                  className="panelToggle"
                  type="button"
                  aria-expanded="true"
                  aria-controls="translation-pane"
                  aria-label="Collapse translation panel"
                  title="Collapse translation panel"
                  onClick={() => setTranslationOpen(false)}
                >
                  ›
                </button>
              </div>
              <div id="translation-content">
                {!selection ? (
            <div className={passage.chunks.length ? 'contextBlock' : 'empty'}>
              <h2>{passage.pending ? 'Preparing passage translation' : passage.error ? 'Passage translation unavailable' : 'Passage in context'}</h2>
              {passage.chunks.map(chunk => <p key={chunk.start}>{chunk.result.full}</p>)}
              {passage.pending && <p role="status">Preparing {passage.completed} of {passage.total || '…'} sections…</p>}
              {passage.error && <><p role="status">{passage.error} Standalone word meanings and grammar are still available.</p><button className="detailButton" onClick={() => setPassageAttempt(value => value + 1)}>Try passage translation again</button></>}
              <p>Select one word for standalone meanings and grammar, or highlight a phrase to explore the prepared translation.</p>
            </div>
                ) : (
            <div>
              <button className="detailButton" onClick={showPassage}>Show passage translation</button>
              <div className="selectedText">“{selection}”</div>
              {displayLoading ? (
                <div className="loading">
                  <i />
                  <i />
                  <i />
                  <span role="status">{multiwordSelection ? span.preparing ? 'Preparing this passage…' : 'Translating the selected phrase…' : 'Looking up this word…'}</span>
                </div>
              ) : displayError ? (
                <div className="error">
                  <p role="status">{displayError}</p>
                  <button
                    onClick={() => {
                      setError("");
                      if (multiwordSelection) span.retry();
                      else void requestTranslation(selection, selectionRange);
                    }}
                  >
                    Try again
                  </button>
                </div>
              ) : (
                <div>
                  <section className="contextBlock">
                    <p className="sectionLabel">{displayedResult.kind === 'word' ? 'LITERAL MEANING' : 'IN CONTEXT'}</p>
                    <h2>{displayedResult.kind === 'word' && displayedResult.status === 'found' ? selection : displayedResult.full}</h2>
                    {displayedResult.note && (
                      <p className="note">{displayedResult.note}</p>
                    )}
                  </section>
                  <section className="breakdown">
                    <div className="breakdownHead">
                      <p className="sectionLabel">{displayedResult.kind === 'word' ? 'MEANINGS & GRAMMAR' : 'WORD BY WORD'}</p>
                      <span>{displayedResult.words.length} {displayedResult.kind === 'word' ? (displayedResult.words.length === 1 ? 'analysis' : 'analyses') : 'words'}</span>
                    </div>
                    <div className="wordList">
                       {displayedResult.words.map((w, i) => {
                         const key = detailCacheKey(selection, w.source, text);
                         const word = displayedResult.kind === 'word' ? w : { ...w, literalDetails: details[key]?.literalDetails };
                         const isDetailLoading = Boolean(detailLoading[key]);
                         if (displayedResult.kind === 'word') return <WordLearningCard key={`${w.source}-${i}`} word={word} />;
                         return (
                         <article className="wordCard" key={`${w.source}-${i}`}>
                           <div className="wordRow">
                             <div>
                               <strong>{word.source}</strong>
                               {word.lemma &&
                                 word.lemma.toLocaleLowerCase("es") !==
                                   word.source.toLocaleLowerCase("es") && (
                                   <small>from {word.lemma}</small>
                                 )}
                             </div>
                             <span>{word.translation}</span>
                           </div>
                           {(word.partOfSpeech || word.form) && (
                             <div className="grammarLine">
                               <b>{word.partOfSpeech}</b>
                               {word.form && <span>{word.form}</span>}
                             </div>
                           )}
                           {word.provenance && <small>Source: {word.provenance}</small>}
                           {word.conjugations && (
                             <details className="conjugation">
                              <summary>
                                View conjugations <i>⌄</i>
                              </summary>
                              <div className="tableScroll">
                                <table>
                                  <thead>
                                    <tr>
                                      <th>Tense</th>
                                      <th>yo</th>
                                      <th>tú</th>
                                      <th>él/ella</th>
                                      <th>nosotros</th>
                                      <th>ellos</th>
                                    </tr>
                                  </thead>
                                  <tbody>
                                     {word.conjugations.map((row) => (
                                      <tr key={row.tense}>
                                        <th>{row.tense}</th>
                                        {row.forms.map((form, index) => (
                                          <td key={index}>{form}</td>
                                        ))}
                                      </tr>
                                    ))}
                                  </tbody>
                                </table>
                               </div>
                             </details>
                           )}
                           {word.literalDetails && <details className="learningDisclosure"><summary>Dictionary meanings and grammar</summary>{word.literalDetails.map((entry, index) => <WordLearningCard key={index} word={entry} />)}</details>}
                           {detailErrors[key] && <p role="status">{detailErrors[key]}</p>}
                           {!word.literalDetails && (
                             <button
                               className="detailButton"
                               type="button"
                               onClick={() => void loadDetails(word.source)}
                               disabled={isDetailLoading}
                             >
                               {isDetailLoading ? "Loading details…" : "View grammar details"}
                             </button>
                           )}
                         </article>
                         );
                       })}
                    </div>
                  </section>
                  <button
                    className="copyButton"
                    onClick={async () => {
                      const stillSelected = selectionRequests.current.snapshot();
                      try {
                        await navigator.clipboard.writeText(displayedResult.full);
                        if (!stillSelected()) return;
                        setCopyError('');
                        setCopied(true);
                        setTimeout(() => { if (stillSelected()) setCopied(false); }, 1400);
                      } catch {
                        if (stillSelected()) setCopyError('Could not access the clipboard. Select the translation and copy it manually.');
                      }
                    }}
                  >
                    {copied ? "Copied" : "Copy translation"}
                  </button>
                  {copyError && <p role="status">{copyError}</p>}
                </div>
              )}
            </div>
                )}
              </div>
            </>
          ) : (
            <button
              className="collapsedRail"
              type="button"
              aria-expanded="false"
              aria-controls="translation-pane"
              aria-label="Open translation panel"
              title="Open translation panel"
              onClick={() => setTranslationOpen(true)}
            >
              <span>‹</span>
              <b>Translation</b>
            </button>
          )}
        </aside>
      </div>
      {showImport && (
        <div className="modalBackdrop" onMouseDown={() => { if (!pdfBusy) setShowImport(false); }}>
          <div className="modal" onMouseDown={(e) => e.stopPropagation()}>
             <button
               className="close"
               ref={importCloseRef}
              disabled={pdfBusy}
              onClick={() => setShowImport(false)}
              aria-label="Close"
            >
              ×
            </button>
            <p className="eyebrow">NEW READING</p>
            <h2>Bring your Spanish text</h2>
            <p className="modalIntro">
              Paste a passage or choose a text-based PDF. Your reading text is
              saved so you can return to it.
            </p>
            <label className="dropzone">
              <input
                type="file"
                accept="application/pdf"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = '';
                  if (file) void loadPdf(file);
                }}
                disabled={pdfBusy}
              />
              <span className="uploadIcon">↑</span>
              <strong>{pdfBusy ? "Reading your PDF…" : "Choose a PDF"}</strong>
              <small>Text-based PDFs · processed in your browser</small>
            </label>
            {importError && <p role="alert">{importError}</p>}
            <div className="divider">
              <span>or paste text</span>
            </div>
            <textarea
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              placeholder="Pega aquí un cuento, artículo o cualquier texto en español…"
            />
            <button
              className="primary"
              disabled={pdfBusy || !draft.trim()}
              onClick={usePastedText}
            >
              Open in reader →
            </button>
          </div>
        </div>
      )}
    </main>
  );
}
