import React, { useState, useEffect } from 'react';
import { db } from './firebase';
import { ref, push, set, onValue, update, remove } from 'firebase/database';

import Analytics from './Analytics';
import SurveyFiles from './SurveyFiles';

const TEMPLATE_PRESETS = {
    'Loan Satisfaction': {
        title: 'Loan Processing Satisfaction Survey',
        description: 'Evaluate the speed, clarity, and quality of our credit and loan services.',
        questions: [
            { text: 'How satisfied are you with the loan processing time?', type: 'rating' },
            { text: 'Was the loan officer helpful and informative?', type: 'rating' },
            { text: 'What improvements do you suggest for our credit services?', type: 'text' }
        ]
    },
    'Member Services': {
        title: 'General Member Services Feedback',
        description: 'Collect insights about branch operations, facilities, and front-desk service.',
        questions: [
            { text: 'Which branch do you visit most?', type: 'mcq', options: ['Barbaza Head Office', 'Pandan', 'Culasi', 'Tibiao', 'Patnongon'] },
            { text: 'Rate the cleanliness and comfort of our facilities.', type: 'rating' },
            { text: 'Describe your most recent experience with our tellers.', type: 'text' }
        ]
    }
};

const normalizeQuestionType = (rawType) => {
    if (rawType === 'short-answer' || rawType === 'paragraph') return 'text';
    if (rawType === 'multiple-choice' || rawType === 'checkboxes' || rawType === 'dropdown') return 'mcq';
    if (rawType === 'linear-scale' || rawType === 'rating') return 'rating';
    if (rawType === 'file-upload' || rawType === 'date' || rawType === 'time') return 'text';
    if (rawType === 'multiple-choice-grid' || rawType === 'checkbox-grid') return 'mcq';
    return rawType;
};

const isChoiceType = (rawType) => normalizeQuestionType(rawType) === 'mcq';
const isRatingType = (rawType) => normalizeQuestionType(rawType) === 'rating';
const isTextType = (rawType) => normalizeQuestionType(rawType) === 'text';
const ANSWERED_SURVEYS_VIEWED_STORAGE_KEY = 'answeredSurveysViewedCounts';
const ADMIN_SECTION_ON_MOUNT_KEY = 'adminSectionOnMount';
const scrollToSectionById = (id, attempts = 12) => {
    const section = document.getElementById(id);
    if (section) {
        section.scrollIntoView({ behavior: 'smooth', block: 'start' });
        return;
    }
    if (attempts > 0) setTimeout(() => scrollToSectionById(id, attempts - 1), 90);
};

const AdminDashboard = () => {
    const [surveys, setSurveys] = useState([]);
    const [newSurvey, setNewSurvey] = useState({ title: '', description: '', questions: [] });
    const [showCreator, setShowCreator] = useState(false);
    const [viewingAnalytics, setViewingAnalytics] = useState(null);
    const [dashboardStatus, setDashboardStatus] = useState('');
    const [editingSurveyId, setEditingSurveyId] = useState(null);
    const [showFilesOnly, setShowFilesOnly] = useState(false);
    const [showTemplatesPanel, setShowTemplatesPanel] = useState(false);
    const [lastPublishedLink, setLastPublishedLink] = useState('');
    const [dashboardSection, setDashboardSection] = useState('published');
    const [activeSurveyActionId, setActiveSurveyActionId] = useState('');
    const [publishedSurveyPage, setPublishedSurveyPage] = useState(1);
    const [responseCountsBySurvey, setResponseCountsBySurvey] = useState({});
    const [viewedResponseCountsBySurvey, setViewedResponseCountsBySurvey] = useState({});

    useEffect(() => {
        const surveysRef = ref(db, 'surveys');
        const unsubscribe = onValue(surveysRef, (snapshot) => {
            const data = snapshot.val();
            if (data) {
                const list = Object.keys(data).map(key => ({
                    id: key,
                    ...data[key]
                })).sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
                setSurveys(list);
            } else {
                setSurveys([]);
            }
        });
        return () => unsubscribe();
    }, []);

    useEffect(() => {
        try {
            const raw = localStorage.getItem(ANSWERED_SURVEYS_VIEWED_STORAGE_KEY);
            const parsed = raw ? JSON.parse(raw) : {};
            if (parsed && typeof parsed === 'object') {
                setViewedResponseCountsBySurvey(parsed);
            }
        } catch (_) {
            setViewedResponseCountsBySurvey({});
        }
    }, []);

    useEffect(() => {
        localStorage.setItem(
            ANSWERED_SURVEYS_VIEWED_STORAGE_KEY,
            JSON.stringify(viewedResponseCountsBySurvey || {})
        );
    }, [viewedResponseCountsBySurvey]);

    useEffect(() => {
        const responsesRef = ref(db, 'responses');
        const unsubscribe = onValue(responsesRef, (snapshot) => {
            const data = snapshot.val();
            if (!data) {
                setResponseCountsBySurvey({});
                return;
            }

            const counts = Object.values(data).reduce((acc, responseItem) => {
                const surveyId = responseItem?.surveyId;
                if (!surveyId) return acc;
                acc[surveyId] = (acc[surveyId] || 0) + 1;
                return acc;
            }, {});

            setResponseCountsBySurvey(counts);
        });
        return () => unsubscribe();
    }, []);

    useEffect(() => {
        const lastStatus = localStorage.getItem('adminDashboardStatus');
        if (lastStatus) setDashboardStatus(lastStatus);
    }, []);

    const buildSurveyShareLink = (surveyId) => {
        if (!surveyId) return '';
        const origin = window.location?.origin || '';
        return `${origin}/?survey=${encodeURIComponent(surveyId)}`;
    };

    const copyToClipboard = async (text) => {
        if (!text) return false;
        try {
            if (navigator?.clipboard?.writeText && window.isSecureContext) {
                await navigator.clipboard.writeText(text);
                return true;
            }
        } catch (_) {
            // Fall back to execCommand below.
        }

        try {
            const textarea = document.createElement('textarea');
            textarea.value = text;
            textarea.setAttribute('readonly', '');
            textarea.style.position = 'absolute';
            textarea.style.left = '-9999px';
            textarea.style.opacity = '0';
            document.body.appendChild(textarea);

            const selection = document.getSelection();
            const savedRange = selection && selection.rangeCount > 0 ? selection.getRangeAt(0) : null;

            textarea.focus();
            textarea.select();
            textarea.setSelectionRange(0, textarea.value.length);

            const copied = document.execCommand('copy');
            document.body.removeChild(textarea);

            if (savedRange && selection) {
                selection.removeAllRanges();
                selection.addRange(savedRange);
            }
            return Boolean(copied);
        } catch (error) {
            return false;
        }
    };

    useEffect(() => {
        const scrollToSurveyCard = (surveyId, attempts = 12) => {
            const card = document.getElementById(`admin-survey-card-${surveyId}`);
            if (card) {
                card.scrollIntoView({ behavior: 'smooth', block: 'start' });
                return;
            }
            if (attempts > 0) setTimeout(() => scrollToSurveyCard(surveyId, attempts - 1), 100);
        };

        const onOpenSurveyDestination = (event) => {
            const surveyId = event.detail?.surveyId;
            if (!surveyId) return;
            setShowFilesOnly(false);
            setShowCreator(false);
            scrollToSurveyCard(surveyId);
        };

        window.addEventListener('openSurveyDestination', onOpenSurveyDestination);
        return () => window.removeEventListener('openSurveyDestination', onOpenSurveyDestination);
    }, []);

    useEffect(() => {
        const scrollToSection = (id, attempts = 12) => {
            const section = document.getElementById(id);
            if (section) {
                section.scrollIntoView({ behavior: 'smooth', block: 'start' });
                return;
            }
            if (attempts > 0) setTimeout(() => scrollToSection(id, attempts - 1), 90);
        };

        const onOpenAdminSection = (event) => {
            const section = event.detail?.section;
            if (section === 'builder') {
                const templateName = event.detail?.template;
                if (templateName && TEMPLATE_PRESETS[templateName]) {
                    setNewSurvey({ ...TEMPLATE_PRESETS[templateName] });
                }
                setShowFilesOnly(false);
                setShowTemplatesPanel(false);
                setEditingSurveyId(null);
                setShowCreator(true);
                scrollToSection('admin-builder');
                return;
            }
            if (section === 'templates') {
                setShowFilesOnly(false);
                setShowCreator(false);
                setShowTemplatesPanel(true);
                scrollToSection('admin-templates');
                return;
            }
            if (section === 'surveys') {
                setShowFilesOnly(false);
                setShowCreator(false);
                setShowTemplatesPanel(false);
                setDashboardSection('published');
                scrollToSection('admin-published-surveys');
                return;
            }
            if (section === 'analytics') {
                setShowFilesOnly(false);
                setShowCreator(false);
                setShowTemplatesPanel(false);
                setDashboardSection('analytics');
                scrollToSection('admin-surveys');
                return;
            }
            if (section === 'files') {
                setShowFilesOnly(true);
                setShowCreator(false);
                setShowTemplatesPanel(false);
                scrollToSection('survey-files-section');
                return;
            }
            if (section === 'recycle-bin') {
                setShowFilesOnly(true);
                setShowCreator(false);
                setShowTemplatesPanel(false);
                scrollToSection('survey-files-section');
                [120, 260, 420].forEach((delay) => {
                    setTimeout(() => {
                        window.dispatchEvent(new CustomEvent('openRecycleBin'));
                    }, delay);
                });
                return;
            }
            if (section === 'home') {
                setShowFilesOnly(false);
                setShowCreator(false);
                setShowTemplatesPanel(false);
                setEditingSurveyId(null);
                setDashboardSection('published');
                scrollToSection('dashboard-content');
            }
        };

        const pendingSection = sessionStorage.getItem(ADMIN_SECTION_ON_MOUNT_KEY);
        if (pendingSection) {
            sessionStorage.removeItem(ADMIN_SECTION_ON_MOUNT_KEY);
            setTimeout(() => {
                onOpenAdminSection({ detail: { section: pendingSection } });
            }, 0);
        }

        window.addEventListener('openAdminSection', onOpenAdminSection);
        return () => window.removeEventListener('openAdminSection', onOpenAdminSection);
    }, []);

    const handleAddQuestion = (type = 'rating') => {
        setNewSurvey({
            ...newSurvey,
            questions: [...newSurvey.questions, { text: '', type, options: isChoiceType(type) ? ['', ''] : [] }]
        });
    };

    const handleSaveSurvey = async (e) => {
        e.preventDefault();
        if (editingSurveyId) {
            await update(ref(db, `surveys/${editingSurveyId}`), {
                ...newSurvey,
                status: 'active',
                updatedAt: new Date().toISOString()
            });
            const link = buildSurveyShareLink(editingSurveyId);
            setLastPublishedLink(link);
            setDashboardStatus('Survey updated successfully. Share link ready below.');
            localStorage.setItem('adminDashboardStatus', 'Survey updated successfully.');
        } else {
            const surveysRef = ref(db, 'surveys');
            const newSurveyRef = push(surveysRef);
            await set(newSurveyRef, {
                ...newSurvey,
                status: 'active',
                createdAt: new Date().toISOString()
            });
            const newId = newSurveyRef.key;
            const link = buildSurveyShareLink(newId);
            setLastPublishedLink(link);
            setDashboardStatus('Survey created successfully. Share link ready below.');
            localStorage.setItem('adminDashboardStatus', 'Survey created successfully.');
        }
        setNewSurvey({ title: '', description: '', questions: [] });
        setEditingSurveyId(null);
        setShowFilesOnly(false);
        setShowTemplatesPanel(false);
        setShowCreator(false);
        setDashboardSection('published');
        setTimeout(() => scrollToSectionById('admin-published-surveys'), 90);
    };

    const handleEditSurvey = (survey) => {
        const safeQuestions = (survey.questions || []).map((q) => ({
            ...q,
            options: Array.isArray(q.options) ? [...q.options] : []
        }));
        setNewSurvey({
            title: survey.title || '',
            description: survey.description || '',
            questions: safeQuestions
        });
        setShowFilesOnly(false);
        setEditingSurveyId(survey.id);
        setShowCreator(true);
        setTimeout(() => {
            const section = document.getElementById('admin-builder');
            if (section) section.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }, 60);
    };

    const handleDeleteSurvey = async (surveyId) => {
        if (!surveyId) return;
        const confirmed = window.confirm('Delete this survey?');
        if (!confirmed) return;
        await remove(ref(db, `surveys/${surveyId}`));
        if (editingSurveyId === surveyId) {
            setEditingSurveyId(null);
            setShowCreator(false);
            setNewSurvey({ title: '', description: '', questions: [] });
        }
        setDashboardStatus('Survey deleted successfully.');
        localStorage.setItem('adminDashboardStatus', 'Survey deleted successfully.');
    };

    const handleCopySurveyLink = async (surveyId) => {
        const link = buildSurveyShareLink(surveyId);
        const ok = await copyToClipboard(link);
        if (ok) {
            setDashboardStatus('Link copied to clipboard.');
            localStorage.setItem('adminDashboardStatus', 'Link copied to clipboard.');
        } else {
            setDashboardStatus('Share link ready below.');
            localStorage.setItem('adminDashboardStatus', 'Share link ready below.');
        }
    };

    const publishedSurveys = surveys.filter((s) => String(s.status || '').toLowerCase() === 'active');
    const publishedSurveysWithResponses = publishedSurveys.filter((s) => (responseCountsBySurvey[s.id] || 0) > 0);
    const markSurveyAnalyticsViewed = (surveyId) => {
        if (!surveyId) return;
        const currentCount = responseCountsBySurvey[surveyId] || 0;
        setViewedResponseCountsBySurvey((prev) => ({
            ...prev,
            [surveyId]: currentCount
        }));
    };
    const publishedRowsPerPage = 10;
    const publishedSurveyTotalPages = Math.max(1, Math.ceil(publishedSurveys.length / publishedRowsPerPage));
    const normalizedPublishedSurveyPage = Math.min(publishedSurveyPage, publishedSurveyTotalPages);
    const publishedSurveyStartIndex = (normalizedPublishedSurveyPage - 1) * publishedRowsPerPage;
    const paginatedPublishedSurveys = publishedSurveys.slice(
        publishedSurveyStartIndex,
        publishedSurveyStartIndex + publishedRowsPerPage
    );
    const publishedEmptyRows = Math.max(0, publishedRowsPerPage - paginatedPublishedSurveys.length);

    return (
        <div id="dashboard-content" className="container">
            <div className="admin-main">
                {/* Share link panel hidden per request */}

                {!showCreator && !showFilesOnly && showTemplatesPanel && (
                    <div id="admin-templates" className="glass-card" style={{ marginBottom: '1rem' }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap' }}>
                            <h3 style={{ margin: 0 }}>Template</h3>
                            <button type="button" className="btn btn-gold" onClick={() => setShowTemplatesPanel(false)}>
                                Close
                            </button>
                        </div>
                        <div style={{ marginTop: '0.9rem' }} className="admin-messages-textbox">
                            <h3>Start With a Template</h3>
                            <p>Pick a ready-made survey to save time.</p>
                        </div>
                        <div className="admin-messages-actions" style={{ marginTop: '0.85rem' }}>
                            <button
                                type="button"
                                className="btn btn-primary"
                                onClick={() => {
                                    setShowTemplatesPanel(false);
                                    const preset = TEMPLATE_PRESETS['Loan Satisfaction'];
                                    setNewSurvey({ ...preset });
                                    setShowCreator(true);
                                    setTimeout(() => scrollToSectionById('admin-builder'), 60);
                                }}
                            >
                                Loan Satisfaction Template
                            </button>
                            <button
                                type="button"
                                className="btn btn-primary"
                                onClick={() => {
                                    setShowTemplatesPanel(false);
                                    const preset = TEMPLATE_PRESETS['Member Services'];
                                    setNewSurvey({ ...preset });
                                    setShowCreator(true);
                                    setTimeout(() => scrollToSectionById('admin-builder'), 60);
                                }}
                            >
                                Member Services Template
                            </button>
                        </div>
                    </div>
                )}

                {showCreator && (
                    <div className="gform-builder-shell">
                    <form id="admin-builder" className="glass-card admin-builder-fullscreen gform-builder" style={{ marginBottom: '2rem' }} onSubmit={handleSaveSurvey}>
                        <div className="gform-header-card">
                            <h3 className="survey-builder-title">{editingSurveyId ? 'Edit Survey' : 'Survey Builder'}</h3>
                            <p className="muted-copy">Create the form title, description, then add questions.</p>
                            <input
                                type="text"
                                placeholder="Form Title"
                                className="input-field"
                                value={newSurvey.title}
                                onChange={(e) => setNewSurvey({ ...newSurvey, title: e.target.value })}
                                required
                            />
                            <textarea
                                placeholder="Form Description"
                                className="input-field"
                                rows={3}
                                value={newSurvey.description}
                                onChange={(e) => setNewSurvey({ ...newSurvey, description: e.target.value })}
                            />
                        </div>

                        <div className="gform-question-list">
                            {newSurvey.questions.map((q, idx) => (
                                <div key={idx} className="gform-question-card">
                                    <p className="gform-question-index">Question {idx + 1}</p>
                                    <div className="gform-question-row">
                                        <input
                                            type="text"
                                            placeholder="Question title"
                                            className="input-field"
                                            value={q.text}
                                            onChange={(e) => {
                                                const qs = [...newSurvey.questions];
                                                qs[idx].text = e.target.value;
                                                setNewSurvey({ ...newSurvey, questions: qs });
                                            }}
                                            required
                                        />
                                            <select
                                                className="input-field gform-type-select"
                                                value={q.type}
                                                onChange={(e) => {
                                                    const qs = [...newSurvey.questions];
                                                    const selectedType = e.target.value;
                                                    qs[idx].type = selectedType;
                                                    if (isChoiceType(selectedType) && !Array.isArray(qs[idx].options)) qs[idx].options = ['', ''];
                                                    setNewSurvey({ ...newSurvey, questions: qs });
                                                }}
                                            >
                                            <option value="short-answer">Short answer</option>
                                            <option value="paragraph">Paragraph</option>
                                            <option value="multiple-choice">Multiple choice</option>
                                            <option value="checkboxes">Checkboxes</option>
                                            <option value="dropdown">Dropdown</option>
                                            <option value="linear-scale">Linear scale (1-5)</option>
                                            <option value="rating">Rating</option>
                                            <option value="file-upload">File upload</option>
                                            <option value="multiple-choice-grid">Multiple choice grid</option>
                                            <option value="checkbox-grid">Checkbox grid</option>
                                            <option value="date">Date</option>
                                            <option value="time">Time</option>
                                        </select>
                                    </div>

                                    {isChoiceType(q.type) && (
                                        <div className="gform-options-wrap">
                                            <p className="gform-preview-hint">
                                                {(q.type === 'checkboxes' || q.type === 'checkbox-grid') ? 'Checkbox options' :
                                                    q.type === 'dropdown' ? 'Dropdown options' :
                                                        (q.type === 'multiple-choice-grid') ? 'Grid row options' : 'Multiple choice options'}
                                            </p>
                                            {q.options.map((opt, optIdx) => (
                                                <input
                                                    key={optIdx}
                                                    type="text"
                                                    placeholder={`Option ${optIdx + 1}`}
                                                    className="input-field gform-option-input"
                                                    value={opt}
                                                    onChange={(e) => {
                                                        const qs = [...newSurvey.questions];
                                                        qs[idx].options[optIdx] = e.target.value;
                                                        setNewSurvey({ ...newSurvey, questions: qs });
                                                    }}
                                                />
                                            ))}
                                            <button
                                                type="button"
                                                className="tab-btn gform-add-option-btn"
                                                onClick={() => {
                                                    const qs = [...newSurvey.questions];
                                                    qs[idx].options.push('');
                                                    setNewSurvey({ ...newSurvey, questions: qs });
                                                }}
                                            >
                                                + Add option
                                            </button>
                                        </div>
                                    )}

                                    {isRatingType(q.type) && (
                                        <div className="gform-options-wrap">
                                            <p className="gform-preview-hint">Scale settings</p>
                                            <div className="gform-scale-row">
                                                <input
                                                    type="number"
                                                    min="1"
                                                    max="9"
                                                    className="input-field gform-option-input"
                                                    placeholder="Min value"
                                                    value={q.scaleMin ?? 1}
                                                    onChange={(e) => {
                                                        const qs = [...newSurvey.questions];
                                                        qs[idx].scaleMin = Number(e.target.value || 1);
                                                        setNewSurvey({ ...newSurvey, questions: qs });
                                                    }}
                                                />
                                                <input
                                                    type="number"
                                                    min="2"
                                                    max="10"
                                                    className="input-field gform-option-input"
                                                    placeholder="Max value"
                                                    value={q.scaleMax ?? 5}
                                                    onChange={(e) => {
                                                        const qs = [...newSurvey.questions];
                                                        qs[idx].scaleMax = Number(e.target.value || 5);
                                                        setNewSurvey({ ...newSurvey, questions: qs });
                                                    }}
                                                />
                                            </div>
                                            <div className="gform-scale-row">
                                                <input
                                                    type="text"
                                                    className="input-field gform-option-input"
                                                    placeholder="Min label (e.g. Poor)"
                                                    value={q.minLabel || ''}
                                                    onChange={(e) => {
                                                        const qs = [...newSurvey.questions];
                                                        qs[idx].minLabel = e.target.value;
                                                        setNewSurvey({ ...newSurvey, questions: qs });
                                                    }}
                                                />
                                                <input
                                                    type="text"
                                                    className="input-field gform-option-input"
                                                    placeholder="Max label (e.g. Excellent)"
                                                    value={q.maxLabel || ''}
                                                    onChange={(e) => {
                                                        const qs = [...newSurvey.questions];
                                                        qs[idx].maxLabel = e.target.value;
                                                        setNewSurvey({ ...newSurvey, questions: qs });
                                                    }}
                                                />
                                            </div>
                                        </div>
                                    )}

                                    {(q.type === 'short-answer' || (q.type === 'text' && isTextType(q.type))) && (
                                        <div className="gform-options-wrap">
                                            <p className="gform-preview-hint">Short answer preview</p>
                                            <input type="text" className="input-field gform-option-input" placeholder="Short answer text" disabled />
                                        </div>
                                    )}

                                    {q.type === 'paragraph' && (
                                        <div className="gform-options-wrap">
                                            <p className="gform-preview-hint">Paragraph preview</p>
                                            <textarea className="input-field gform-option-input" rows={3} placeholder="Long answer text" disabled />
                                        </div>
                                    )}

                                    {q.type === 'date' && (
                                        <div className="gform-options-wrap">
                                            <p className="gform-preview-hint">Date input preview</p>
                                            <input type="date" className="input-field gform-option-input" disabled />
                                        </div>
                                    )}

                                    {q.type === 'time' && (
                                        <div className="gform-options-wrap">
                                            <p className="gform-preview-hint">Time input preview</p>
                                            <input type="time" className="input-field gform-option-input" disabled />
                                        </div>
                                    )}

                                    {q.type === 'file-upload' && (
                                        <div className="gform-options-wrap">
                                            <p className="gform-preview-hint">File upload preview</p>
                                            <input type="file" className="input-field gform-option-input" disabled />
                                        </div>
                                    )}

                                    <div className="gform-question-actions">
                                        <button
                                            type="button"
                                            className="btn btn-gold"
                                            onClick={() => {
                                                const qs = newSurvey.questions.filter((_, i) => i !== idx);
                                                setNewSurvey({ ...newSurvey, questions: qs });
                                            }}
                                        >
                                            Remove Question
                                        </button>
                                    </div>
                                </div>
                            ))}
                        </div>

                        <div className="gform-add-question-row">
                            <button type="button" className="btn btn-gold" onClick={() => handleAddQuestion('rating')}>+ Linear Scale</button>
                            <button type="button" className="btn btn-gold" onClick={() => handleAddQuestion('mcq')}>+ Multiple Choice</button>
                            <button type="button" className="btn btn-gold" onClick={() => handleAddQuestion('text')}>+ Short Answer</button>
                        </div>

                        <div className="gform-footer-actions">
                            <button
                                type="button"
                                className="btn btn-gold"
                                onClick={() => {
                                    setShowCreator(false);
                                    setEditingSurveyId(null);
                                    setNewSurvey({ title: '', description: '', questions: [] });
                                }}
                            >
                                Back
                            </button>
                            {editingSurveyId && (
                                <button
                                    type="button"
                                    className="btn btn-gold"
                                    onClick={() => handleDeleteSurvey(editingSurveyId)}
                                >
                                    Delete
                                </button>
                            )}
                            <button type="submit" className="btn btn-primary gform-submit-btn">
                                {editingSurveyId ? 'Save Edit' : 'Publish Survey'}
                            </button>
                        </div>
                    </form>
                    <aside className="gform-float-tools" aria-label="Question tools">
                        <button type="button" className="gform-tool-btn" title="Add linear scale" onClick={() => handleAddQuestion('rating')}>+</button>
                        <button type="button" className="gform-tool-btn" title="Add multiple choice" onClick={() => handleAddQuestion('mcq')}>◉</button>
                        <button type="button" className="gform-tool-btn" title="Add short answer" onClick={() => handleAddQuestion('text')}>T</button>
                    </aside>
                    </div>
                )}

                {!showCreator && !showTemplatesPanel && (
                    <>
                        {!showFilesOnly && dashboardSection === 'published' && (
                        <div id="admin-published-surveys" className="survey-list published-surveys-dashboard">
                            <h3>Published Surveys</h3>
                            <p className="muted-copy">Published survey</p>
                            {publishedSurveys.length === 0 && (
                                <div className="glass-card" style={{ marginTop: '1rem' }}>
                                    <h4 style={{ margin: 0 }}>No Surveys Yet</h4>
                                    <p style={{ marginTop: '0.4rem' }}>Create your first survey using a template or manual builder.</p>
                                </div>
                            )}
                            <div className="published-surveys-table-wrap glass-card">
                                <table className="published-surveys-table">
                                    <thead>
                                        <tr>
                                            <th>Title</th>
                                            <th>Description</th>
                                            <th>Status</th>
                                            <th>Created</th>
                                            <th className="published-surveys-actions-col">Action</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {paginatedPublishedSurveys.map((s) => (
                                            <tr id={`admin-survey-card-${s.id}`} key={s.id}>
                                                <td>{s.title || 'Untitled Survey'}</td>
                                                <td>{s.description || '-'}</td>
                                                <td>
                                                    <span className={`published-status-pill ${String(s.status || '').toLowerCase() === 'active' ? 'is-active' : 'is-draft'}`}>
                                                        {String(s.status || 'draft').toUpperCase()}
                                                    </span>
                                                </td>
                                                <td>{s.createdAt ? new Date(s.createdAt).toLocaleString() : '-'}</td>
                                                <td className="published-surveys-actions-col">
                                                    <div className="published-row-actions">
                                                        <button
                                                            type="button"
                                                            className="published-row-actions-trigger"
                                                            onClick={() => setActiveSurveyActionId((prev) => (prev === s.id ? '' : s.id))}
                                                            aria-label={`Open actions for ${s.title || 'survey'}`}
                                                        >
                                                            ...
                                                        </button>
                                                        {activeSurveyActionId === s.id && (
                                                            <div className="published-row-actions-menu">
                                                                <button type="button" onClick={() => { handleEditSurvey(s); setActiveSurveyActionId(''); }}>
                                                                    Edit
                                                                </button>
                                                                <button type="button" onClick={() => { handleDeleteSurvey(s.id); setActiveSurveyActionId(''); }}>
                                                                    Delete
                                                                </button>
                                                                <button type="button" onClick={() => { setViewingAnalytics(s); setActiveSurveyActionId(''); }}>
                                                                    View Analytics
                                                                </button>
                                                                <button type="button" onClick={async () => { await handleCopySurveyLink(s.id); setActiveSurveyActionId(''); }}>
                                                                    Copy Link
                                                                </button>
                                                            </div>
                                                        )}
                                                    </div>
                                                </td>
                                            </tr>
                                        ))}
                                        {publishedEmptyRows > 0 && Array.from({ length: publishedEmptyRows }).map((_, idx) => (
                                            <tr key={`published-empty-${idx}`} className="published-surveys-empty-row">
                                                <td colSpan={5}>{idx === 0 && publishedSurveys.length === 0 ? 'No published surveys yet.' : ''}</td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                                <div className="published-surveys-pagination">
                                    <button
                                        type="button"
                                        className="btn btn-gold"
                                        disabled={normalizedPublishedSurveyPage <= 1}
                                        onClick={() => setPublishedSurveyPage((prev) => Math.max(1, prev - 1))}
                                    >
                                        Prev
                                    </button>
                                    <span>{`Page ${normalizedPublishedSurveyPage} of ${publishedSurveyTotalPages}`}</span>
                                    <button
                                        type="button"
                                        className="btn btn-gold"
                                        disabled={normalizedPublishedSurveyPage >= publishedSurveyTotalPages}
                                        onClick={() => setPublishedSurveyPage((prev) => Math.min(publishedSurveyTotalPages, prev + 1))}
                                    >
                                        Next
                                    </button>
                                </div>
                            </div>
                        </div>
                        )}

                        {!showFilesOnly && dashboardSection === 'analytics' && (
                        <div id="admin-surveys" className="survey-list published-surveys-dashboard">
                            <h3>Analytics</h3>
                            <p className="muted-copy">Select a survey from the left to view analytics on the right.</p>
                            <div className="analytics-split-layout">
                                <div className="analytics-split-list">
                                    {publishedSurveysWithResponses.length === 0 && (
                                        <div className="glass-card" style={{ marginTop: '1rem' }}>
                                            <h4 style={{ margin: 0 }}>No Answered Surveys Yet</h4>
                                            <p style={{ marginTop: '0.4rem' }}>Once members submit responses, those surveys will automatically show here.</p>
                                        </div>
                                    )}
                                    {publishedSurveysWithResponses.map((s) => {
                                        const responseCount = responseCountsBySurvey[s.id] || 0;
                                        const viewedCount = viewedResponseCountsBySurvey[s.id] || 0;
                                        const hasUnviewedAnswers = responseCount > viewedCount;
                                        const isSelected = viewingAnalytics?.id === s.id;
                                        return (
                                            <button
                                                type="button"
                                                key={`analytics-${s.id}`}
                                                className={`glass-card analytics-survey-mini-card ${hasUnviewedAnswers ? 'analytics-survey-card-unviewed' : ''} ${isSelected ? 'is-selected' : ''}`}
                                                onClick={() => {
                                                    markSurveyAnalyticsViewed(s.id);
                                                    setViewingAnalytics(s);
                                                }}
                                            >
                                                <h4 style={{ margin: 0 }}>{s.title}</h4>
                                                <p style={{ margin: '0.25rem 0', fontSize: '0.82rem' }}>{s.description || '-'}</p>
                                                <p style={{ margin: 0, fontSize: '0.8rem', fontWeight: 700 }}>
                                                    Responses: {responseCount}
                                                </p>
                                            </button>
                                        );
                                    })}
                                </div>
                                <div className="analytics-split-view">
                                    {viewingAnalytics ? (
                                        <Analytics survey={viewingAnalytics} onBack={() => setViewingAnalytics(null)} embedded />
                                    ) : (
                                        <div className="glass-card" style={{ minHeight: '320px', display: 'grid', placeItems: 'center' }}>
                                            <p className="muted-copy" style={{ margin: 0 }}>Choose a survey card to display analytics.</p>
                                        </div>
                                    )}
                                </div>
                            </div>
                        </div>
                        )}

                        {showFilesOnly && <SurveyFiles />}
                    </>
                )}
            </div>
        </div>
    );
};

export default AdminDashboard;
