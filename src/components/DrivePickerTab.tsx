import React, { useCallback, useEffect, useState } from 'react';
import {
  CloudUpload,
  Download,
  ExternalLink,
  FileText,
  FlaskConical,
  FolderOpen,
  Loader2,
  RefreshCw,
  Search,
  Trash2,
} from 'lucide-react';
import { readVmFileApi, writeVmFileApi } from '../lib/api';
import {
  deleteGoogleDriveFile,
  downloadGoogleDriveTextFile,
  listGoogleDriveFiles,
  openGoogleDrivePicker,
  uploadTextFileToGoogleDrive,
  type GoogleDriveFileItem,
} from '../lib/googleDrive';
import { GoogleSignInButton } from './GoogleSignInButton';

interface DrivePickerTabProps {
  accessToken: string | null;
  userEmail: string | null;
  accentColor: string;
  onConnectGoogleDrive: () => Promise<string | null>;
  onImportedToVm: (vmPath: string) => Promise<void>;
  onSendToPaperNotebook: (title: string, text: string) => void;
}

export const DrivePickerTab: React.FC<DrivePickerTabProps> = ({
  accessToken,
  userEmail,
  accentColor,
  onConnectGoogleDrive,
  onImportedToVm,
  onSendToPaperNotebook,
}) => {
  const [files, setFiles] = useState<GoogleDriveFileItem[]>([]);
  const [pickedFile, setPickedFile] = useState<GoogleDriveFileItem | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [loadingList, setLoadingList] = useState(false);
  const [openingPicker, setOpeningPicker] = useState(false);
  const [busyFileId, setBusyFileId] = useState<string | null>(null);
  const [vmUploadPath, setVmUploadPath] = useState('/workspace/self_ui.json');
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Explicit Confirmation Modals for mutating/destructive Google Drive operations
  const [pendingDelete, setPendingDelete] = useState<GoogleDriveFileItem | null>(null);
  const [pendingUpload, setPendingUpload] = useState<{ vmPath: string; driveName: string } | null>(null);
  const [confirmingAction, setConfirmingAction] = useState(false);

  const loadFiles = useCallback(
    async (token: string, queryText = '') => {
      setLoadingList(true);
      setErrorMsg(null);
      try {
        const list = await listGoogleDriveFiles(token, queryText);
        setFiles(list);
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'Failed to list Google Drive files.');
      } finally {
        setLoadingList(false);
      }
    },
    []
  );

  useEffect(() => {
    if (accessToken) {
      void loadFiles(accessToken);
    }
  }, [accessToken, loadFiles]);

  const handleOpenPicker = async () => {
    if (!accessToken) return;
    setOpeningPicker(true);
    setErrorMsg(null);
    try {
      const selected = await openGoogleDrivePicker(accessToken);
      if (selected) {
        setPickedFile(selected);
        setStatusMsg(`Selected "${selected.name}" from Google Picker.`);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Google Picker failed to open.');
    } finally {
      setOpeningPicker(false);
    }
  };

  const handleImportToVm = async (file: GoogleDriveFileItem) => {
    if (!accessToken) return;
    setBusyFileId(file.id);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const text = await downloadGoogleDriveTextFile(accessToken, file);
      const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 80) || 'drive_file.txt';
      const destPath = `/workspace/drive_imports/${safeName}`;
      await writeVmFileApi(destPath, text);
      await onImportedToVm(destPath);
      setStatusMsg(`Imported "${file.name}" into ${destPath}.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to import file into LinuxVM.');
    } finally {
      setBusyFileId(null);
    }
  };

  const handleSendToPaper = async (file: GoogleDriveFileItem) => {
    if (!accessToken) return;
    setBusyFileId(file.id);
    setErrorMsg(null);
    try {
      const text = await downloadGoogleDriveTextFile(accessToken, file);
      onSendToPaperNotebook(file.name, text);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not read document for Paper-to-Code.');
    } finally {
      setBusyFileId(null);
    }
  };

  const executeConfirmedUpload = async () => {
    if (!accessToken || !pendingUpload) return;
    setConfirmingAction(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const vmFile = await readVmFileApi(pendingUpload.vmPath);
      const mime = pendingUpload.driveName.endsWith('.json')
        ? 'application/json'
        : pendingUpload.driveName.endsWith('.html')
          ? 'text/html'
          : 'text/plain';
      const uploaded = await uploadTextFileToGoogleDrive(
        accessToken,
        pendingUpload.driveName,
        vmFile.content,
        mime
      );
      setStatusMsg(`Uploaded "${uploaded.name}" to your Google Drive.`);
      setPendingUpload(null);
      await loadFiles(accessToken, searchQuery);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Drive upload failed.');
      setPendingUpload(null);
    } finally {
      setConfirmingAction(false);
    }
  };

  const executeConfirmedDelete = async () => {
    if (!accessToken || !pendingDelete) return;
    setConfirmingAction(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      await deleteGoogleDriveFile(accessToken, pendingDelete.id);
      setFiles((prev) => prev.filter((f) => f.id !== pendingDelete.id));
      if (pickedFile?.id === pendingDelete.id) setPickedFile(null);
      setStatusMsg(`Deleted "${pendingDelete.name}" from Google Drive.`);
      setPendingDelete(null);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to delete file.');
      setPendingDelete(null);
    } finally {
      setConfirmingAction(false);
    }
  };

  if (!accessToken) {
    return (
      <div className="bg-[#111827] border border-slate-800 rounded-2xl p-6 sm:p-8 max-w-xl mx-auto text-center space-y-5">
        <div className="w-14 h-14 rounded-2xl bg-sky-500/15 text-sky-400 flex items-center justify-center mx-auto">
          <FolderOpen className="w-7 h-7" />
        </div>
        <div className="space-y-2">
          <h1 className="text-xl font-bold text-white">Connect Google Drive & Picker</h1>
          <p className="text-sm text-slate-400">
            Sign in with Google to browse files with Google Picker, import documents or papers directly into your LinuxVM workspace, and back up apps to Google Drive.
          </p>
        </div>
        <div className="flex justify-center">
          <GoogleSignInButton
            onClick={() => void onConnectGoogleDrive()}
            label={userEmail ? 'Reconnect Google Drive' : 'Sign in with Google'}
          />
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Header & Picker CTA */}
      <section className="bg-[#111827] border border-slate-800 rounded-2xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-lg font-bold text-white">Google Drive & Picker</h1>
          <p className="text-xs text-slate-400 mt-0.5">
            Connected as {userEmail || 'Google account'} · Import Drive files into /workspace/drive_imports or send straight to Paper-to-Code.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            disabled={openingPicker}
            onClick={() => void handleOpenPicker()}
            style={{ backgroundColor: accentColor }}
            className="min-h-[44px] px-4 rounded-xl text-xs font-semibold text-white inline-flex items-center gap-2 hover:opacity-90 disabled:opacity-60"
          >
            {openingPicker ? <Loader2 className="w-4 h-4 animate-spin" /> : <FolderOpen className="w-4 h-4" />}
            <span>Open Google Picker</span>
          </button>
          <button
            type="button"
            disabled={loadingList}
            onClick={() => void loadFiles(accessToken, searchQuery)}
            className="min-h-[44px] min-w-[44px] rounded-xl bg-[#0B1120] border border-slate-800 text-slate-300 hover:text-white inline-flex items-center justify-center"
            aria-label="Refresh Drive files"
          >
            <RefreshCw className={`w-4 h-4 ${loadingList ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </section>

      {(statusMsg || errorMsg) && (
        <div
          className={`px-4 py-2.5 rounded-xl text-xs font-mono border ${
            errorMsg
              ? 'bg-red-950/50 border-red-900 text-red-200'
              : 'bg-emerald-950/40 border-emerald-800 text-emerald-200'
          }`}
        >
          {errorMsg || statusMsg}
        </div>
      )}

      {/* Highlighted Picked File from Google Picker */}
      {pickedFile && (
        <section className="bg-[#0F172A] border border-blue-500/40 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="text-xs font-semibold text-blue-400">Selected via Google Picker</div>
            <div className="text-sm font-semibold text-white truncate">{pickedFile.name}</div>
            <div className="text-xs font-mono text-slate-400 truncate">{pickedFile.mimeType}</div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={busyFileId === pickedFile.id}
              onClick={() => void handleImportToVm(pickedFile)}
              className="min-h-[42px] px-3.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-xs font-semibold text-white inline-flex items-center gap-1.5"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Import to VM</span>
            </button>
            <button
              type="button"
              disabled={busyFileId === pickedFile.id}
              onClick={() => void handleSendToPaper(pickedFile)}
              className="min-h-[42px] px-3.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-white inline-flex items-center gap-1.5"
            >
              <FlaskConical className="w-3.5 h-3.5" />
              <span>Paper → Code</span>
            </button>
          </div>
        </section>
      )}

      {/* Upload VM File to Google Drive */}
      <section className="bg-[#111827] border border-slate-800 rounded-2xl p-4 space-y-3">
        <div className="text-sm font-semibold text-white">Save LinuxVM File to Google Drive</div>
        <div className="flex flex-col sm:flex-row gap-2.5">
          <input
            type="text"
            value={vmUploadPath}
            onChange={(e) => setVmUploadPath(e.target.value)}
            placeholder="/workspace/self_ui.json"
            className="flex-1 min-h-[44px] px-3.5 rounded-xl bg-[#0B1120] border border-slate-700 text-sm font-mono text-white focus:outline-none focus:border-blue-500"
          />
          <button
            type="button"
            disabled={!vmUploadPath.trim()}
            onClick={() => {
              const clean = vmUploadPath.trim();
              const base = clean.split('/').pop() || 'linuxvm-export.txt';
              setPendingUpload({ vmPath: clean, driveName: base });
            }}
            className="min-h-[44px] px-4 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-semibold text-white inline-flex items-center justify-center gap-2 whitespace-nowrap"
          >
            <CloudUpload className="w-4 h-4" />
            <span>Upload to Drive</span>
          </button>
        </div>
      </section>

      {/* Drive File Search & Browser */}
      <section className="bg-[#111827] border border-slate-800 rounded-2xl p-4 space-y-4">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void loadFiles(accessToken, searchQuery);
          }}
          className="flex gap-2"
        >
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search your Google Drive files..."
              className="w-full min-h-[44px] pl-10 pr-3.5 rounded-xl bg-[#0B1120] border border-slate-700 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-blue-500"
            />
          </div>
          <button
            type="submit"
            disabled={loadingList}
            className="min-h-[44px] px-4 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-white"
          >
            Search
          </button>
        </form>

        {loadingList ? (
          <div className="py-10 text-center text-xs text-slate-400">Loading Google Drive files...</div>
        ) : files.length === 0 ? (
          <div className="py-10 text-center text-xs text-slate-400">
            No matching files found. Use Open Google Picker to select files from Drive.
          </div>
        ) : (
          <div className="divide-y divide-slate-800/80">
            {files.map((file) => (
              <div
                key={file.id}
                className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="flex items-start gap-3 min-w-0">
                  <FileText className="w-4 h-4 text-sky-400 mt-0.5 shrink-0" />
                  <div className="min-w-0">
                    <div className="text-sm font-medium text-white truncate">{file.name}</div>
                    <div className="text-xs font-mono text-slate-500 truncate">
                      {file.mimeType}
                      {file.modifiedTime ? ` · ${new Date(file.modifiedTime).toLocaleDateString()}` : ''}
                    </div>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    disabled={busyFileId === file.id}
                    onClick={() => void handleImportToVm(file)}
                    className="min-h-[40px] px-3 rounded-lg bg-[#0B1120] border border-slate-800 hover:border-slate-600 text-xs font-medium text-slate-200 inline-flex items-center gap-1.5"
                  >
                    {busyFileId === file.id ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Download className="w-3.5 h-3.5" />
                    )}
                    <span>To VM</span>
                  </button>
                  <button
                    type="button"
                    disabled={busyFileId === file.id}
                    onClick={() => void handleSendToPaper(file)}
                    className="min-h-[40px] px-3 rounded-lg bg-[#0B1120] border border-slate-800 hover:border-slate-600 text-xs font-medium text-violet-300 inline-flex items-center gap-1.5"
                  >
                    <FlaskConical className="w-3.5 h-3.5" />
                    <span>Paper</span>
                  </button>
                  {file.webViewLink && (
                    <a
                      href={file.webViewLink}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="min-h-[40px] min-w-[40px] rounded-lg bg-[#0B1120] border border-slate-800 text-slate-400 hover:text-white inline-flex items-center justify-center"
                      aria-label={`Open ${file.name} in Google Drive`}
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                  )}
                  <button
                    type="button"
                    onClick={() => setPendingDelete(file)}
                    className="min-h-[40px] min-w-[40px] rounded-lg bg-[#0B1120] border border-slate-800 text-red-400 hover:bg-red-950/50 inline-flex items-center justify-center"
                    aria-label={`Delete ${file.name} from Google Drive`}
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Mandatory Confirmation Modal: Upload VM File to Google Drive */}
      {pendingUpload && (
        <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-[#111827] border border-slate-700 rounded-2xl p-5 space-y-4">
            <h3 className="text-base font-semibold text-white">Upload File to Google Drive?</h3>
            <p className="text-sm text-slate-300">
              Confirm uploading <span className="font-mono text-white">{pendingUpload.vmPath}</span> as{' '}
              <span className="font-semibold text-white">{pendingUpload.driveName}</span> to your Google Drive.
            </p>
            <div className="flex justify-end gap-2.5">
              <button
                type="button"
                disabled={confirmingAction}
                onClick={() => setPendingUpload(null)}
                className="min-h-[44px] px-4 rounded-xl bg-slate-800 hover:bg-slate-700 text-sm font-medium text-slate-200"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={confirmingAction}
                onClick={() => void executeConfirmedUpload()}
                style={{ backgroundColor: accentColor }}
                className="min-h-[44px] px-4 rounded-xl text-sm font-semibold text-white inline-flex items-center gap-2"
              >
                {confirmingAction && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>Confirm Upload</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Mandatory Confirmation Modal: Delete File from Google Drive */}
      {pendingDelete && (
        <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-[#111827] border border-red-900/70 rounded-2xl p-5 space-y-4">
            <h3 className="text-base font-semibold text-white">Delete from Google Drive?</h3>
            <p className="text-sm text-slate-300">
              Are you sure you want to permanently delete{' '}
              <span className="font-semibold text-white">{pendingDelete.name}</span> from your Google Drive? This action cannot be undone.
            </p>
            <div className="flex justify-end gap-2.5">
              <button
                type="button"
                disabled={confirmingAction}
                onClick={() => setPendingDelete(null)}
                className="min-h-[44px] px-4 rounded-xl bg-slate-800 hover:bg-slate-700 text-sm font-medium text-slate-200"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={confirmingAction}
                onClick={() => void executeConfirmedDelete()}
                className="min-h-[44px] px-4 rounded-xl bg-red-600 hover:bg-red-500 text-sm font-semibold text-white inline-flex items-center gap-2"
              >
                {confirmingAction && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>Confirm Delete</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
