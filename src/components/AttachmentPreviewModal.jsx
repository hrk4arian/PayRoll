import { useEffect, useState } from 'react';
import {
  AlertCircle,
  Download,
  ExternalLink,
  FileText,
  Loader2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { isoToDisplayDate } from './DateMaskInput';
import { getEmployeeAttachmentUrl } from '../api/payrollApi';

function formatBytes(bytes) {
  const n = Number(bytes) || 0;
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(2)} MB`;
}

export default function AttachmentPreviewModal({ attachment, onClose }) {
  const [zoomed, setZoomed] = useState(false);
  const [blobUrl, setBlobUrl] = useState(null);
  const [resolvedMime, setResolvedMime] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const fallbackViewUrl = attachment
    ? attachment.viewUrl ||
      getEmployeeAttachmentUrl(attachment.ldgno ?? attachment.employee_id, attachment.id, false)
    : null;

  const fallbackDownloadUrl = attachment
    ? attachment.downloadUrl ||
      getEmployeeAttachmentUrl(attachment.ldgno ?? attachment.employee_id, attachment.id, true) ||
      fallbackViewUrl
    : null;

  useEffect(() => {
    setZoomed(false);
    setBlobUrl(null);
    setResolvedMime(attachment?.mime_type || '');
    setError('');

    if (!attachment) {
      setLoading(false);
      return undefined;
    }

    if (!fallbackViewUrl) {
      setLoading(false);
      setError('Unable to load attachment: missing valid employee ID.');
      return undefined;
    }

    if (attachment.isLocal || fallbackViewUrl.startsWith('blob:')) {
      setBlobUrl(fallbackViewUrl);
      setResolvedMime(attachment.mime_type || '');
      setLoading(false);
      return undefined;
    }

    const controller = new AbortController();
    let createdObjectUrl = null;
    setLoading(true);

    (async () => {
      try {
        const resp = await fetch(fallbackViewUrl, { signal: controller.signal });
        if (!resp.ok) {
          let msg = `Failed to load document preview (HTTP ${resp.status}).`;
          try {
            const payload = await resp.json();
            if (payload?.error) msg = payload.error;
          } catch {
            // ignore non-JSON error body
          }
          throw new Error(msg);
        }

        const headerMime = resp.headers.get('Content-Type')?.split(';')[0].trim();
        const mime = headerMime || attachment.mime_type || 'application/octet-stream';
        const buffer = await resp.arrayBuffer();
        if (controller.signal.aborted) return;

        const typedBlob = new Blob([buffer], { type: mime });
        createdObjectUrl = URL.createObjectURL(typedBlob);
        setResolvedMime(mime);
        setBlobUrl(createdObjectUrl);
        setLoading(false);
      } catch (err) {
        if (err?.name === 'AbortError') return;
        setError(err?.message || 'Failed to load document preview.');
        setLoading(false);
      }
    })();

    return () => {
      controller.abort();
      if (createdObjectUrl) {
        URL.revokeObjectURL(createdObjectUrl);
      }
    };
  }, [attachment, fallbackViewUrl]);

  useEffect(() => {
    if (!attachment) return undefined;
    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [attachment, onClose]);

  if (!attachment) return null;

  const activeMime = resolvedMime || attachment.mime_type || '';
  const isPdf = activeMime === 'application/pdf';
  const isImage = activeMime.startsWith('image/');
  const openTabHref = fallbackViewUrl || blobUrl;
  const downloadHref = fallbackDownloadUrl || blobUrl;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Document Preview"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/65 backdrop-blur-[1px] p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-4xl rounded-xl bg-white shadow-2xl border border-slate-200 overflow-hidden flex flex-col max-h-[92vh]">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 bg-slate-900 text-white">
          <div className="flex items-center gap-2.5 min-w-0">
            <FileText className="w-4 h-4 text-indigo-300 shrink-0" />
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="text-sm font-semibold truncate">{attachment.description}</h3>
                {attachment.doc_type ? (
                  <span className="rounded bg-indigo-500/30 border border-indigo-400/40 px-2 py-0.5 text-[10px] font-semibold text-indigo-100">
                    {attachment.doc_type}
                  </span>
                ) : null}
              </div>
              <p className="text-xs text-slate-300 truncate">
                {isoToDisplayDate(attachment.doc_date) || attachment.doc_date} •{' '}
                {attachment.file_name} ({formatBytes(attachment.file_size)})
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {isImage && blobUrl && !loading && !error && (
              <button
                type="button"
                onClick={() => setZoomed((z) => !z)}
                className="inline-flex items-center gap-1 rounded-md bg-slate-800 px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700 transition cursor-pointer"
                title={zoomed ? 'Fit to window' : 'Zoom actual size'}
              >
                {zoomed ? <ZoomOut className="w-3.5 h-3.5" /> : <ZoomIn className="w-3.5 h-3.5" />}
                {zoomed ? 'Fit' : 'Zoom'}
              </button>
            )}

            {openTabHref ? (
              <a
                href={openTabHref}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 rounded-md bg-indigo-600 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-indigo-500 transition"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                Open in New Tab
              </a>
            ) : (
              <button
                type="button"
                disabled
                className="inline-flex items-center gap-1 rounded-md bg-slate-700 px-2.5 py-1.5 text-xs font-semibold text-slate-400 cursor-not-allowed"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                Open in New Tab
              </button>
            )}

            {downloadHref ? (
              <a
                href={downloadHref}
                download={attachment.file_name}
                className="inline-flex items-center gap-1 rounded-md bg-slate-800 px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700 transition"
              >
                <Download className="w-3.5 h-3.5" />
                Download
              </a>
            ) : (
              <button
                type="button"
                disabled
                className="inline-flex items-center gap-1 rounded-md bg-slate-800 px-2.5 py-1.5 text-xs font-medium text-slate-500 cursor-not-allowed"
              >
                <Download className="w-3.5 h-3.5" />
                Download
              </button>
            )}

            <button
              type="button"
              onClick={onClose}
              className="rounded-md p-1.5 text-slate-300 hover:bg-slate-800 hover:text-white transition cursor-pointer"
              aria-label="Close preview modal"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Preview Body */}
        <div className="flex-1 overflow-auto bg-slate-100 p-4 flex items-center justify-center min-h-[360px]">
          {loading ? (
            <div className="flex flex-col items-center gap-2 text-slate-600 py-12">
              <Loader2 className="w-6 h-6 animate-spin text-indigo-600" />
              <p className="text-sm font-medium">Loading document preview…</p>
            </div>
          ) : error ? (
            <div className="p-8 text-center space-y-3 bg-white rounded-lg border border-rose-200 max-w-md">
              <AlertCircle className="w-7 h-7 text-rose-500 mx-auto" />
              <p className="text-sm font-medium text-rose-700">{error}</p>
              {openTabHref && (
                <a
                  href={openTabHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700 transition"
                >
                  <ExternalLink className="w-4 h-4" />
                  Open in New Tab
                </a>
              )}
            </div>
          ) : isImage && blobUrl ? (
            <img
              src={blobUrl}
              alt={attachment.description || attachment.file_name}
              className={
                zoomed
                  ? 'max-w-none rounded shadow-md bg-white'
                  : 'max-h-[75vh] max-w-full object-contain rounded shadow-md bg-white'
              }
            />
          ) : isPdf && blobUrl ? (
            <iframe
              src={`${blobUrl}#toolbar=1`}
              title={attachment.file_name}
              className="w-full h-[75vh] rounded border border-slate-300 bg-white"
            />
          ) : (
            <div className="p-8 text-center space-y-3 bg-white rounded-lg border border-slate-200">
              <p className="text-sm text-slate-600">Preview unavailable for this file type.</p>
              {openTabHref && (
                <a
                  href={openTabHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white"
                >
                  <ExternalLink className="w-4 h-4" />
                  Open in New Tab
                </a>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
