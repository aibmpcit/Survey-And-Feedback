import React, { useEffect, useMemo, useState } from 'react';
import { db } from './firebase';
import { ref, onValue, remove, push, set } from 'firebase/database';

const VIEWED_FILES_STORAGE_KEY = 'surveyFilesViewedKeys';
const HIDDEN_FILES_STORAGE_KEY = 'surveyFilesHiddenKeys';
const DELETED_FILES_STORAGE_KEY = 'surveyFilesDeletedKeys';
const LOCAL_RECYCLE_BIN_STORAGE_KEY = 'surveyFilesLocalRecycleBin';

const GOOGLE_FORM_CSV_URL =
  'https://docs.google.com/spreadsheets/d/1eQ7bxF2XQz3IjgGDdViWFZRFti2MPn6qFU1zOj49Mnw/gviz/tq?tqx=out:csv&sheet=Form%20Responses%201';
const GOOGLE_SHEET_BASE_URL =
  'https://docs.google.com/spreadsheets/d/1eQ7bxF2XQz3IjgGDdViWFZRFti2MPn6qFU1zOj49Mnw/edit';

const parseCsvLine = (line) => {
  const cells = [];
  let value = '';
  let inQuotes = false;

  for (let i = 0; i < line.length; i += 1) {
    const char = line[i];

    if (char === '"') {
      if (inQuotes && line[i + 1] === '"') {
        value += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
      continue;
    }

    if (char === ',' && !inQuotes) {
      cells.push(value);
      value = '';
      continue;
    }

    value += char;
  }

  cells.push(value);
  return cells;
};

const parseCsv = (csvText) => {
  const lines = String(csvText || '')
    .split(/\r?\n/)
    .filter((line) => line.trim().length > 0);

  if (lines.length === 0) return [];

  const headers = parseCsvLine(lines[0]).map((item) => String(item || '').trim());
  return lines.slice(1).map((line) => {
    const values = parseCsvLine(line);
    return headers.reduce((acc, header, index) => {
      acc[header || `Column ${index + 1}`] = values[index] || '';
      return acc;
    }, {});
  });
};

const SurveyFiles = () => {
  const [files, setFiles] = useState([]);
  const [recycleBinFiles, setRecycleBinFiles] = useState([]);
  const [localRecycleBinFiles, setLocalRecycleBinFiles] = useState(() => {
    try {
      const raw = localStorage.getItem(LOCAL_RECYCLE_BIN_STORAGE_KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  });
  const [surveysMap, setSurveysMap] = useState({});
  const [selectedFileKey, setSelectedFileKey] = useState('');
  const [showRecycleBinFullscreen, setShowRecycleBinFullscreen] = useState(false);
  const [viewedFileKeys, setViewedFileKeys] = useState(() => {
    try {
      const raw = localStorage.getItem(VIEWED_FILES_STORAGE_KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  });
  const [hiddenFileKeys, setHiddenFileKeys] = useState(() => {
    try {
      const raw = localStorage.getItem(HIDDEN_FILES_STORAGE_KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  });
  const [deletedFileKeys, setDeletedFileKeys] = useState(() => {
    try {
      const raw = localStorage.getItem(DELETED_FILES_STORAGE_KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  });
  const [googleResponses, setGoogleResponses] = useState([]);
  const [googleLoading, setGoogleLoading] = useState(true);
  const [googleError, setGoogleError] = useState('');
  const [isDeletingFile, setIsDeletingFile] = useState(false);
  const [selectedRecycleIds, setSelectedRecycleIds] = useState([]);
  const [surveyFilesPage, setSurveyFilesPage] = useState(1);

  useEffect(() => {
    localStorage.setItem(VIEWED_FILES_STORAGE_KEY, JSON.stringify(viewedFileKeys));
    window.dispatchEvent(new CustomEvent('surveyFilesStateChanged'));
  }, [viewedFileKeys]);

  useEffect(() => {
    localStorage.setItem(HIDDEN_FILES_STORAGE_KEY, JSON.stringify(hiddenFileKeys));
    window.dispatchEvent(new CustomEvent('surveyFilesStateChanged'));
  }, [hiddenFileKeys]);

  useEffect(() => {
    localStorage.setItem(DELETED_FILES_STORAGE_KEY, JSON.stringify(deletedFileKeys));
    window.dispatchEvent(new CustomEvent('surveyFilesStateChanged'));
  }, [deletedFileKeys]);

  useEffect(() => {
    localStorage.setItem(LOCAL_RECYCLE_BIN_STORAGE_KEY, JSON.stringify(localRecycleBinFiles));
    window.dispatchEvent(new CustomEvent('surveyFilesStateChanged'));
  }, [localRecycleBinFiles]);

  const markFileAsViewed = (fileKey) => {
    if (!fileKey) return;
    setViewedFileKeys((prev) => (prev.includes(fileKey) ? prev : [...prev, fileKey]));
  };

  const handleDeleteFile = async (record) => {
    if (!record || isDeletingFile) return;
    const isFirebase = record.source === 'firebase';
    const fileId = record?.file?.id;
    if (isFirebase && !fileId) {
      alert('Unable to delete file: missing file id.');
      return;
    }
    const confirmed = window.confirm(
      isFirebase
        ? 'Delete this survey file?'
        : 'Remove this link file from your dashboard list?'
    );
    if (!confirmed) return;

    try {
      setIsDeletingFile(true);
      setDeletedFileKeys((prev) => (prev.includes(record.key) ? prev : [...prev, record.key]));
      if (isFirebase) {
        const deletedAt = new Date().toISOString();
        const recyclePayload = {
          ...record.file,
          originalFileId: fileId,
          deletedAt,
        };

        setFiles((prev) => prev.filter((item) => item.id !== fileId));
        setRecycleBinFiles((prev) => [{ recycleId: `pending-${fileId}`, ...recyclePayload }, ...prev]);

        const recycleBinRef = ref(db, 'recycleBinSurveyFiles');
        const newRecycleRef = push(recycleBinRef);
        await set(newRecycleRef, recyclePayload);
        await remove(ref(db, `surveyFiles/${fileId}`));
      } else {
        const deletedAt = new Date().toISOString();
        setLocalRecycleBinFiles((prev) => [
          {
            recycleId: `local-${record.key}-${Date.now()}`,
            source: record.source,
            recordKey: record.key,
            file: record.file,
            deletedAt,
          },
          ...prev,
        ]);
        setHiddenFileKeys((prev) => (prev.includes(record.key) ? prev : [...prev, record.key]));
      }
      setSelectedFileKey((prev) => (prev === record.key ? '' : prev));
      setViewedFileKeys((prev) => prev.filter((key) => key !== record.key));
    } catch (error) {
      setDeletedFileKeys((prev) => prev.filter((key) => key !== record.key));
      if (isFirebase && fileId) {
        setFiles((prev) => {
          const exists = prev.some((item) => item.id === fileId);
          if (exists) return prev;
          return [record.file, ...prev].sort((a, b) => new Date(b.timestamp || 0) - new Date(a.timestamp || 0));
        });
        setRecycleBinFiles((prev) => prev.filter((item) => item.originalFileId !== fileId));
      }
      const message = error?.message ? `Unable to delete file: ${error.message}` : 'Unable to delete file right now.';
      alert(message);
    } finally {
      setIsDeletingFile(false);
    }
  };

  useEffect(() => {
    const filesRef = ref(db, 'surveyFiles');
    const unsubscribe = onValue(filesRef, (snapshot) => {
      const data = snapshot.val();
      if (!data) {
        setFiles([]);
        return;
      }
      const list = Object.keys(data)
        .map((key) => ({ id: key, ...data[key] }))
        .sort((a, b) => new Date(b.timestamp || 0) - new Date(a.timestamp || 0));
      setFiles(list);
    });
    return () => unsubscribe();
  }, []);

  useEffect(() => {
    const recycleBinRef = ref(db, 'recycleBinSurveyFiles');
    const unsubscribe = onValue(recycleBinRef, (snapshot) => {
      const data = snapshot.val();
      if (!data) {
        setRecycleBinFiles([]);
        return;
      }
      const list = Object.keys(data)
        .map((key) => ({ recycleId: key, ...data[key] }))
        .sort((a, b) => new Date(b.deletedAt || 0) - new Date(a.deletedAt || 0));
      setRecycleBinFiles(list);
    });
    return () => unsubscribe();
  }, []);

  useEffect(() => {
    const surveysRef = ref(db, 'surveys');
    const unsubscribe = onValue(surveysRef, (snapshot) => {
      const data = snapshot.val();
      if (!data) {
        setSurveysMap({});
        return;
      }
      const map = Object.keys(data).reduce((acc, key) => {
        acc[key] = data[key];
        return acc;
      }, {});
      setSurveysMap(map);
    });
    return () => unsubscribe();
  }, []);

  useEffect(() => {
    let isActive = true;

    const loadGoogleResponses = async () => {
      try {
        setGoogleLoading(true);
        setGoogleError('');

        const response = await fetch(GOOGLE_FORM_CSV_URL);
        if (!response.ok) throw new Error('Google Sheet request failed.');

        const csvText = await response.text();
        const rows = parseCsv(csvText);

        const mapped = rows
          .map((row, index) => {
            const timestamp = row.Timestamp || row.timestamp || row.Date || '';
            const answers = Object.entries(row).reduce((acc, [key, value]) => {
              if (!key || /^timestamp$/i.test(key)) return acc;
              const normalizedValue = String(value || '').trim();
              if (!normalizedValue) return acc;
              acc[key] = normalizedValue;
              return acc;
            }, {});

            return {
              id: `google-${index + 1}`,
              timestamp,
              answers,
              sheetRowNumber: index + 2,
            };
          })
          .sort((a, b) => new Date(b.timestamp || 0) - new Date(a.timestamp || 0));

        if (!isActive) return;
        setGoogleResponses(mapped);
      } catch (error) {
        if (!isActive) return;
        setGoogleResponses([]);
        setGoogleError('Unable to load Google Form responses right now.');
      } finally {
        if (isActive) setGoogleLoading(false);
      }
    };

    loadGoogleResponses();
    return () => {
      isActive = false;
    };
  }, []);

  useEffect(() => {
    const onOpenSurveyFile = (event) => {
      const fileId = event.detail?.fileId;
      const surveyId = event.detail?.surveyId;
      if (fileId) {
        const exactMatch = files.find((item) => item.id === fileId);
        if (exactMatch) {
          setSelectedFileKey(`firebase:${exactMatch.id}`);
          return;
        }
      }
      if (!surveyId) return;
      const latestMatch = files.find((item) => item.surveyId === surveyId);
      if (latestMatch) setSelectedFileKey(`firebase:${latestMatch.id}`);
    };

    window.addEventListener('openSurveyFile', onOpenSurveyFile);
    return () => window.removeEventListener('openSurveyFile', onOpenSurveyFile);
  }, [files]);

  useEffect(() => {
    const onOpenRecycleBin = () => {
      setShowRecycleBinFullscreen(true);
    };
    window.addEventListener('openRecycleBin', onOpenRecycleBin);
    return () => window.removeEventListener('openRecycleBin', onOpenRecycleBin);
  }, []);

  const getSurveyTitle = (file) => {
    return file.surveyTitle || surveysMap[file.surveyId]?.title || 'Unknown Survey';
  };

  const getQuestionText = (file, qIndex) => {
    return surveysMap[file.surveyId]?.questions?.[qIndex]?.text || `Question ${Number(qIndex) + 1}`;
  };

  const getFileRatingStats = (file) => {
    const surveyQuestions = surveysMap[file.surveyId]?.questions || [];
    let ratingCount = 0;
    let ratingSum = 0;

    Object.entries(file.answers || {}).forEach(([qIndex, value]) => {
      const question = surveyQuestions[Number(qIndex)];
      if (question?.type !== 'rating') return;
      const numeric = Number(value);
      if (Number.isFinite(numeric) && numeric >= 1 && numeric <= 5) {
        ratingCount += 1;
        ratingSum += numeric;
      }
    });

    return {
      count: ratingCount,
      average: ratingCount > 0 ? (ratingSum / ratingCount).toFixed(1) : null,
    };
  };

  const allFiles = useMemo(() => {
    const firebaseFiles = files.map((file) => ({
      key: `firebase:${file.id}`,
      source: 'firebase',
      timestamp: file.timestamp,
      file,
    }));

    const googleFiles = googleResponses.map((item) => ({
      key: `google:${item.id}`,
      source: 'google',
      timestamp: item.timestamp,
      file: item,
    }));

    return [...firebaseFiles, ...googleFiles]
      .filter((item) => !hiddenFileKeys.includes(item.key) && !deletedFileKeys.includes(item.key))
      .sort((a, b) => new Date(b.timestamp || 0) - new Date(a.timestamp || 0));
  }, [files, googleResponses, hiddenFileKeys, deletedFileKeys]);

  const selectedRecord = useMemo(
    () => allFiles.find((item) => item.key === selectedFileKey) || null,
    [allFiles, selectedFileKey]
  );
  const combinedRecycleBinFiles = useMemo(
    () =>
      [...localRecycleBinFiles, ...recycleBinFiles].sort(
        (a, b) => new Date(b.deletedAt || 0) - new Date(a.deletedAt || 0)
      ),
    [localRecycleBinFiles, recycleBinFiles]
  );
  const surveyFilesRowsPerPage = 10;
  const surveyFilesTotalPages = Math.max(1, Math.ceil(allFiles.length / surveyFilesRowsPerPage));
  const normalizedSurveyFilesPage = Math.min(surveyFilesPage, surveyFilesTotalPages);
  const surveyFilesStartIndex = (normalizedSurveyFilesPage - 1) * surveyFilesRowsPerPage;
  const paginatedFiles = allFiles.slice(
    surveyFilesStartIndex,
    surveyFilesStartIndex + surveyFilesRowsPerPage
  );
  const surveyFilesEmptyRows = Math.max(0, surveyFilesRowsPerPage - paginatedFiles.length);

  useEffect(() => {
    if (!selectedFileKey) return;
    markFileAsViewed(selectedFileKey);
  }, [selectedFileKey]);

  const handleRestoreFromRecycleBin = async (item) => {
    if (!item?.recycleId) return;
    if (item.source === 'google') {
      setLocalRecycleBinFiles((prev) => prev.filter((entry) => entry.recycleId !== item.recycleId));
      if (item.recordKey) {
        setHiddenFileKeys((prev) => prev.filter((key) => key !== item.recordKey));
        setDeletedFileKeys((prev) => prev.filter((key) => key !== item.recordKey));
      }
      return;
    }
    const { recycleId, originalFileId, deletedAt, ...restoredPayload } = item;
    if (originalFileId) {
      await set(ref(db, `surveyFiles/${originalFileId}`), restoredPayload);
      const restoredKey = `firebase:${originalFileId}`;
      setHiddenFileKeys((prev) => prev.filter((key) => key !== restoredKey));
      setDeletedFileKeys((prev) => prev.filter((key) => key !== restoredKey));
      setViewedFileKeys((prev) => prev.filter((key) => key !== restoredKey));
    } else {
      const surveyFilesRef = ref(db, 'surveyFiles');
      const restoredRef = push(surveyFilesRef);
      await set(restoredRef, restoredPayload);
    }
    await remove(ref(db, `recycleBinSurveyFiles/${recycleId}`));
  };

  const handleDeleteForever = async (item) => {
    if (!item?.recycleId) return;
    const confirmed = window.confirm('Delete this file forever?');
    if (!confirmed) return;
    if (item.source === 'google') {
      setLocalRecycleBinFiles((prev) => prev.filter((entry) => entry.recycleId !== item.recycleId));
      return;
    }
    await remove(ref(db, `recycleBinSurveyFiles/${item.recycleId}`));
  };

  const handleToggleRecycleItem = (recycleId) => {
    if (!recycleId) return;
    setSelectedRecycleIds((prev) =>
      prev.includes(recycleId) ? prev.filter((id) => id !== recycleId) : [...prev, recycleId]
    );
  };

  const handleToggleSelectAllRecycle = () => {
    if (selectedRecycleIds.length === combinedRecycleBinFiles.length) {
      setSelectedRecycleIds([]);
      return;
    }
    setSelectedRecycleIds(combinedRecycleBinFiles.map((item) => item.recycleId).filter(Boolean));
  };

  const handleDeleteSelectedRecycle = async () => {
    if (selectedRecycleIds.length === 0) return;
    const confirmed = window.confirm(`Delete ${selectedRecycleIds.length} selected file(s) forever?`);
    if (!confirmed) return;
    const selectedSet = new Set(selectedRecycleIds);
    const selectedItems = combinedRecycleBinFiles.filter((item) => selectedSet.has(item.recycleId));
    for (const item of selectedItems) {
      if (item.source === 'google') {
        setLocalRecycleBinFiles((prev) => prev.filter((entry) => entry.recycleId !== item.recycleId));
      } else if (item.recycleId) {
        await remove(ref(db, `recycleBinSurveyFiles/${item.recycleId}`));
      }
    }
    setSelectedRecycleIds([]);
  };

  useEffect(() => {
    setSelectedRecycleIds((prev) =>
      prev.filter((id) => combinedRecycleBinFiles.some((item) => item.recycleId === id))
    );
  }, [combinedRecycleBinFiles]);

  return (
    <>
      {!showRecycleBinFullscreen && (
      <div id="survey-files-section" className="glass-card" style={{ marginTop: '2rem' }}>
        <h3>Survey Files</h3>
        <p className="muted-copy">All submitted surveys are saved here and can be opened for viewing.</p>

        {googleError && (
          <div className="glass-card" style={{ marginTop: '1rem', background: 'rgba(0,0,0,0.02)' }}>
            <h4 style={{ margin: 0 }}>Google Form Source</h4>
            <p style={{ marginTop: '0.4rem' }}>{googleError}</p>
          </div>
        )}

        {googleLoading && (
          <div className="glass-card" style={{ marginTop: '1rem', background: 'rgba(0,0,0,0.02)' }}>
            <h4 style={{ margin: 0 }}>Google Form Source</h4>
            <p style={{ marginTop: '0.4rem' }}>Loading Google Form responses...</p>
          </div>
        )}

        {allFiles.length === 0 && !googleLoading && (
          <div className="glass-card" style={{ marginTop: '1rem', background: 'rgba(0,0,0,0.02)' }}>
            <h4 style={{ margin: 0 }}>No Survey Files Yet</h4>
            <p style={{ marginTop: '0.4rem' }}>Submitted survey files will appear here automatically.</p>
          </div>
        )}

        <div className="survey-files-table-wrap">
          <table className="survey-files-table">
            <thead>
              <tr>
                <th>Survey</th>
                <th>Submitted</th>
                <th>Rating</th>
                <th className="survey-files-actions-col">Actions</th>
              </tr>
            </thead>
            <tbody>
              {paginatedFiles.map((record) => {
                const isNewFile = !viewedFileKeys.includes(record.key);
                const ratingText = record.source === 'firebase'
                  ? (() => {
                      const ratingStats = getFileRatingStats(record.file);
                      return ratingStats.count === 0
                        ? 'No rating answers'
                        : `${ratingStats.average} / 5 (${ratingStats.count})`;
                    })()
                  : `${Object.keys(record.file.answers || {}).length} answered`;
                return (
                  <tr key={record.key} className={isNewFile ? 'survey-files-row-new' : ''}>
                    <td>{record.source === 'firebase' ? getSurveyTitle(record.file) : 'Google Form Response'}</td>
                    <td>{new Date(record.timestamp || '').toLocaleString()}</td>
                    <td>{ratingText}</td>
                    <td className="survey-files-actions-col">
                      <div className="survey-files-row-actions">
                        <button
                          type="button"
                          className="btn btn-primary survey-files-icon-btn"
                          onClick={() => setSelectedFileKey(record.key)}
                          aria-label="View file"
                          title="View"
                        >
                          <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" focusable="false">
                            <path d="M12 5c5.5 0 9.9 3.4 11 7-1.1 3.6-5.5 7-11 7S2.1 15.6 1 12c1.1-3.6 5.5-7 11-7Zm0 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8Z" fill="currentColor" />
                          </svg>
                        </button>
                        <button
                          type="button"
                          className="btn survey-file-delete-btn survey-files-icon-btn"
                          onClick={() => handleDeleteFile(record)}
                          disabled={isDeletingFile}
                          aria-label={isDeletingFile ? 'Deleting file' : 'Delete file'}
                          title={isDeletingFile ? 'Deleting...' : 'Delete'}
                        >
                          {isDeletingFile ? (
                            '...'
                          ) : (
                            <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" focusable="false">
                              <path d="M9 3h6l1 2h4v2H4V5h4l1-2Zm-1 6h8l-1 10H9L8 9Zm2 2v6h2v-6h-2Zm4 0v6h2v-6h-2Z" fill="currentColor" />
                            </svg>
                          )}
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
              {surveyFilesEmptyRows > 0 && Array.from({ length: surveyFilesEmptyRows }).map((_, idx) => (
                <tr key={`survey-files-empty-${idx}`} className="survey-files-empty-row">
                  <td colSpan={4}>{idx === 0 && allFiles.length === 0 ? 'No survey files yet.' : ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="survey-files-pagination">
            <button
              type="button"
              className="btn btn-gold"
              disabled={normalizedSurveyFilesPage <= 1}
              onClick={() => setSurveyFilesPage((prev) => Math.max(1, prev - 1))}
            >
              Prev
            </button>
            <span>{`Page ${normalizedSurveyFilesPage} of ${surveyFilesTotalPages}`}</span>
            <button
              type="button"
              className="btn btn-gold"
              disabled={normalizedSurveyFilesPage >= surveyFilesTotalPages}
              onClick={() => setSurveyFilesPage((prev) => Math.min(surveyFilesTotalPages, prev + 1))}
            >
              Next
            </button>
          </div>
        </div>
      </div>
      )}

      {showRecycleBinFullscreen && (
        <div id="recycle-bin-section" className="glass-card" style={{ marginTop: '1rem' }}>
          <div className="survey-file-fullscreen-head">
            <h3 style={{ margin: 0 }}>Recycle Bin</h3>
            <button type="button" className="btn btn-gold" onClick={() => setShowRecycleBinFullscreen(false)}>
              Close
            </button>
          </div>
          <p className="muted-copy" style={{ marginTop: '0.5rem' }}>
            Deleted survey files are stored here until permanently removed.
          </p>
          {combinedRecycleBinFiles.length > 0 && (
            <div style={{ marginTop: '0.7rem', display: 'flex', gap: '0.5rem', alignItems: 'center', flexWrap: 'wrap' }}>
              <button type="button" className="btn btn-primary" onClick={handleToggleSelectAllRecycle}>
                {selectedRecycleIds.length === combinedRecycleBinFiles.length ? 'Unselect All' : 'Select All'}
              </button>
              <button
                type="button"
                className="btn survey-file-delete-btn"
                onClick={handleDeleteSelectedRecycle}
                disabled={selectedRecycleIds.length === 0}
              >
                Delete Selected ({selectedRecycleIds.length})
              </button>
            </div>
          )}
          {combinedRecycleBinFiles.length === 0 && (
            <p className="muted-copy" style={{ marginTop: '0.7rem' }}>Recycle bin is empty.</p>
          )}
          {combinedRecycleBinFiles.map((item) => (
            <div key={`fullscreen-${item.recycleId}`} className="survey-file-row">
              <div style={{ display: 'flex', alignItems: 'flex-start', gap: '0.6rem', flex: 1 }}>
                <input
                  type="checkbox"
                  checked={selectedRecycleIds.includes(item.recycleId)}
                  onChange={() => handleToggleRecycleItem(item.recycleId)}
                  aria-label="Select recycle bin item"
                  style={{ marginTop: '0.2rem' }}
                />
              <div>
                <p className="sidebar-notification-text">
                  {item.source === 'google'
                    ? 'Google Form Response'
                    : item.surveyTitle || surveysMap[item.surveyId]?.title || 'Unknown Survey'}
                </p>
                <p className="sidebar-notification-meta">Deleted: {new Date(item.deletedAt || '').toLocaleString()}</p>
                <p className="sidebar-notification-meta">
                  Submitted: {new Date(item.file?.timestamp || item.timestamp || '').toLocaleString()}
                </p>
              </div>
              </div>
              <div style={{ display: 'flex', gap: '0.45rem', flexWrap: 'wrap' }}>
                <button type="button" className="btn btn-primary" onClick={() => handleRestoreFromRecycleBin(item)}>
                  Restore
                </button>
                <button type="button" className="btn survey-file-delete-btn" onClick={() => handleDeleteForever(item)}>
                  Delete Forever
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {selectedRecord && selectedRecord.source === 'firebase' && (
        <div className="survey-file-fullscreen">
          <div className="survey-file-fullscreen-card">
            <div className="survey-file-fullscreen-head">
              <h3 style={{ margin: 0 }}>File Details</h3>
              <div style={{ display: 'flex', gap: '0.5rem' }}>
                <button
                  type="button"
                  className="btn survey-file-delete-btn"
                  onClick={() => handleDeleteFile(selectedRecord)}
                  disabled={isDeletingFile}
                >
                  {isDeletingFile ? 'Deleting...' : 'Delete File'}
                </button>
                <button type="button" className="btn btn-gold" onClick={() => setSelectedFileKey('')}>
                  Close
                </button>
              </div>
            </div>
            <p className="muted-copy" style={{ marginTop: '0.5rem' }}>
              {getSurveyTitle(selectedRecord.file)} | {new Date(selectedRecord.file.timestamp || '').toLocaleString()}
            </p>
            <p className="muted-copy" style={{ marginTop: '0.3rem' }}>
              {(() => {
                const ratingStats = getFileRatingStats(selectedRecord.file);
                return ratingStats.count === 0
                  ? 'Rating Summary: No rating answers in this file.'
                  : `Rating Summary: ${ratingStats.average} / 5 from ${ratingStats.count} rating answer(s).`;
              })()}
            </p>
            {Object.keys(selectedRecord.file.answers || {}).map((qIndex) => (
              <div key={qIndex} className="survey-file-answer">
                <p style={{ margin: 0 }}>
                  <strong>{getQuestionText(selectedRecord.file, qIndex)}</strong>
                </p>
                <p style={{ margin: '0.3rem 0 0' }}>{String(selectedRecord.file.answers[qIndex])}</p>
              </div>
            ))}
          </div>
        </div>
      )}

      {selectedRecord && selectedRecord.source === 'google' && (
        <div className="survey-file-fullscreen">
          <div className="survey-file-fullscreen-card">
            <div className="survey-file-fullscreen-head">
              <h3 style={{ margin: 0 }}>Google Form Response Details</h3>
              <div style={{ display: 'flex', gap: '0.5rem' }}>
                <button
                  type="button"
                  className="btn survey-file-delete-btn"
                  onClick={() => handleDeleteFile(selectedRecord)}
                  disabled={isDeletingFile}
                >
                  {isDeletingFile ? 'Deleting...' : 'Delete File'}
                </button>
                <button type="button" className="btn btn-gold" onClick={() => setSelectedFileKey('')}>
                  Close
                </button>
              </div>
            </div>
            <p className="muted-copy" style={{ marginTop: '0.5rem' }}>
              {new Date(selectedRecord.file.timestamp || '').toLocaleString()}
            </p>
            <button
              type="button"
              className="btn btn-primary"
              style={{ marginTop: '0.6rem' }}
              onClick={() => {
                const row = selectedRecord.file.sheetRowNumber;
                const url = Number.isFinite(row)
                  ? `${GOOGLE_SHEET_BASE_URL}#gid=0&range=A${row}`
                  : GOOGLE_SHEET_BASE_URL;
                window.open(url, '_blank', 'noopener,noreferrer');
              }}
            >
              Open Link
            </button>
            {Object.keys(selectedRecord.file.answers || {}).length === 0 && (
              <p style={{ marginTop: '0.3rem' }}>No answers found in this response row.</p>
            )}
            {Object.entries(selectedRecord.file.answers || {}).map(([question, value]) => (
              <div key={question} className="survey-file-answer">
                <p style={{ margin: 0 }}>
                  <strong>{question}</strong>
                </p>
                <p style={{ margin: '0.3rem 0 0' }}>{String(value)}</p>
              </div>
            ))}
          </div>
        </div>
      )}
    </>
  );
};

export default SurveyFiles;
