import React, { useState, useEffect } from 'react';
import { db } from './firebase';
import { ref, onValue, update, remove } from 'firebase/database';

const Analytics = ({ survey, onBack, embedded = false }) => {
    const [responses, setResponses] = useState([]);
    const [loading, setLoading] = useState(true);
    const [isEditingSurvey, setIsEditingSurvey] = useState(false);
    const [editTitle, setEditTitle] = useState(survey.title || '');
    const [editDescription, setEditDescription] = useState(survey.description || '');
    const [replyDrafts, setReplyDrafts] = useState({});
    const [activeReplyKey, setActiveReplyKey] = useState('');
    const [statusMessage, setStatusMessage] = useState('');
    const safeSurvey = survey || {};
    const surveyId = safeSurvey.id || '';
    const surveyQuestions = Array.isArray(safeSurvey.questions) ? safeSurvey.questions : [];
    const ratingPalette = ['#77b7ff', '#5ca8ff', '#4198ff', '#2e86f2', '#1f72d5'];

    const formatDateTime = (isoValue) => {
        return new Date(isoValue).toLocaleString();
    };

    useEffect(() => {
        const responsesRef = ref(db, 'responses');
        const unsubscribe = onValue(responsesRef, (snapshot) => {
            const data = snapshot.val();
            if (data) {
                const list = Object.keys(data)
                    .map((key) => ({ id: key, ...data[key] }))
                    .filter((r) => r.surveyId === survey.id);
                setResponses(list);
            } else {
                setResponses([]);
            }
            setLoading(false);
        });
        return () => unsubscribe();
    }, [surveyId]);

    const calculateStats = (qIdx) => {
        const q = surveyQuestions[qIdx];
        if (!q) return 'No question data available.';
        const answers = responses.map(r => r.answers?.[qIdx]).filter(a => a !== undefined);

        if (answers.length === 0) return 'No responses yet for this question.';

        if (q.type === 'rating') {
            const sum = answers.reduce((a, b) => a + Number(b), 0);
            return `Average rating: ${(sum / answers.length).toFixed(1)} / 5.0`;
        }

        if (q.type === 'mcq') {
            const counts = {};
            answers.forEach((a) => {
                counts[a] = (counts[a] || 0) + 1;
            });
            return Object.entries(counts)
                .map(([opt, count]) => `${opt}: ${count}`)
                .join(' | ');
        }

        return `${answers.length} text responses submitted.`;
    };

    const getQuestionAnswers = (qIdx) =>
        responses.map((r) => r.answers?.[qIdx]).filter((a) => a !== undefined && String(a).trim() !== '');

    const getChoiceCounts = (qIdx) => {
        const counts = {};
        getQuestionAnswers(qIdx).forEach((answer) => {
            const key = String(answer).trim();
            counts[key] = (counts[key] || 0) + 1;
        });
        return counts;
    };

    const getRatingDistribution = (qIdx) => {
        const counts = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
        getQuestionAnswers(qIdx).forEach((value) => {
            const numeric = Number(value);
            if (Number.isFinite(numeric) && numeric >= 1 && numeric <= 5) {
                counts[numeric] += 1;
            }
        });
        return counts;
    };

    const getOverallRatingStats = () => {
        let total = 0;
        let count = 0;
        surveyQuestions.forEach((q, idx) => {
            if (q.type !== 'rating') return;
            getQuestionAnswers(idx).forEach((value) => {
                const numeric = Number(value);
                if (Number.isFinite(numeric) && numeric >= 1 && numeric <= 5) {
                    total += numeric;
                    count += 1;
                }
            });
        });
        return {
            count,
            average: count > 0 ? (total / count).toFixed(1) : '0.0'
        };
    };

    const getTopQuestion = () => {
        let top = { idx: -1, count: 0 };
        surveyQuestions.forEach((_, idx) => {
            const count = getQuestionAnswers(idx).length;
            if (count > top.count) top = { idx, count };
        });
        return top;
    };

    const handleSaveSurveyEdit = async () => {
        if (!editTitle.trim()) {
            alert('Survey title is required.');
            return;
        }
        const updatedAt = new Date().toISOString();
        await update(ref(db, `surveys/${surveyId}`), {
            title: editTitle.trim(),
            description: editDescription.trim(),
            updatedAt
        });
        const message = `Survey details updated on ${formatDateTime(updatedAt)}.`;
        setStatusMessage(message);
        localStorage.setItem('adminDashboardStatus', message);
        setIsEditingSurvey(false);
    };

    const handleDeleteSurvey = async () => {
        const confirmed = window.confirm('Delete this survey? This action cannot be undone.');
        if (!confirmed) return;
        await remove(ref(db, `surveys/${surveyId}`));
        alert('Survey deleted.');
        onBack();
    };

    const handleReplySubmit = async (responseId, qIdx) => {
        const key = `${responseId}-${qIdx}`;
        const replyText = (replyDrafts[key] || '').trim();
        if (!replyText) {
            alert('Reply cannot be empty.');
            return;
        }
        const updatedAt = new Date().toISOString();
        await update(ref(db, `responses/${responseId}`), {
            [`adminReplies/${qIdx}`]: replyText,
            [`adminReplyUpdatedAt/${qIdx}`]: updatedAt
        });
        setReplyDrafts((prev) => ({ ...prev, [key]: '' }));
        setActiveReplyKey('');
        const message = `Reply updated on ${formatDateTime(updatedAt)}.`;
        setStatusMessage(message);
        localStorage.setItem('adminDashboardStatus', message);
    };

    const overallRating = getOverallRatingStats();
    const topQuestion = getTopQuestion();
    const activeResponseRate = surveyQuestions.length > 0
        ? Math.round((responses.length / Math.max(1, responses.length)) * 100)
        : 0;

    return (
        <div className={embedded ? '' : 'container analytics-page'}>
            {!embedded && (
                <button className="btn btn-gold" onClick={onBack} style={{ marginBottom: '1rem' }}>&lt; Back to dashboard</button>
            )}
            <div className={`glass-card analytics-shell analytics-panel-full ${embedded ? 'analytics-panel-embedded' : ''}`}>
                <h1>Survey Analytics</h1>
                {statusMessage && (
                    <p className="status-message status-success">{statusMessage}</p>
                )}

                        {!isEditingSurvey ? (
                            <>
                                <p><strong>{safeSurvey.title}</strong></p>
                                <p className="muted-copy">{safeSurvey.description}</p>
                            </>
                        ) : (
                            <div className="analytics-edit-box">
                                <input
                                    className="input-field"
                                    type="text"
                                    value={editTitle}
                                    onChange={(e) => setEditTitle(e.target.value)}
                                    placeholder="Survey Title"
                                />
                                <textarea
                                    className="input-field"
                                    rows="3"
                                    value={editDescription}
                                    onChange={(e) => setEditDescription(e.target.value)}
                                    placeholder="Survey Description"
                                />
                            </div>
                        )}

                        <div className="analytics-actions">
                            {!isEditingSurvey ? (
                                <button className="btn btn-primary" onClick={() => setIsEditingSurvey(true)}>Edit Survey</button>
                            ) : (
                                <button className="btn btn-primary" onClick={handleSaveSurveyEdit}>Save Changes</button>
                            )}
                            {isEditingSurvey && (
                                <button
                                    className="btn btn-gold"
                                    onClick={() => {
                                        setIsEditingSurvey(false);
                                        setEditTitle(safeSurvey.title || '');
                                        setEditDescription(safeSurvey.description || '');
                                    }}
                                >
                                    Cancel Edit
                                </button>
                            )}
                            <button className="btn analytics-delete-btn" onClick={handleDeleteSurvey}>Delete Survey</button>
                        </div>

                        <div className="analytics-kpi-grid">
                            <div className="analytics-kpi-card">
                                <p className="analytics-kpi-label">Total Responses</p>
                                <p className="analytics-kpi-value">{responses.length}</p>
                            </div>
                            <div className="analytics-kpi-card">
                                <p className="analytics-kpi-label">Overall Rating Avg</p>
                                <p className="analytics-kpi-value">{overallRating.average}</p>
                                <p className="analytics-kpi-meta">{overallRating.count} rating answers</p>
                            </div>
                            <div className="analytics-kpi-card">
                                <p className="analytics-kpi-label">Most Answered Question</p>
                                <p className="analytics-kpi-value">
                                    {topQuestion.idx >= 0 ? `Q${topQuestion.idx + 1}` : '-'}
                                </p>
                                <p className="analytics-kpi-meta">
                                    {topQuestion.count} responses
                                </p>
                            </div>
                            <div className="analytics-kpi-card">
                                <p className="analytics-kpi-label">Response Coverage</p>
                                <p className="analytics-kpi-value">{activeResponseRate}%</p>
                                <p className="analytics-kpi-meta">Based on saved responses</p>
                            </div>
                        </div>
                        {loading && <p className="muted-copy">Loading analytics...</p>}
                        {!loading && responses.length === 0 && (
                            <div className="glass-card" style={{ marginTop: '1rem', background: 'rgba(0,0,0,0.02)' }}>
                                <h4 style={{ margin: 0 }}>No Response Data Yet</h4>
                                <p style={{ marginTop: '0.45rem' }}>Once members submit this survey, insights will appear here automatically.</p>
                            </div>
                        )}

                        <div className="analytics-questions-grid">
                            {surveyQuestions.map((q, idx) => (
                                <div key={idx} className="glass-card analytics-question-card" style={{ marginBottom: '1rem', background: 'rgba(0,0,0,0.02)' }}>
                                    <p><strong>{idx + 1}. {q.text}</strong></p>
                                    <div className="analytics-question-stat">
                                        {calculateStats(idx)}
                                    </div>

                                    {q.type === 'rating' && (
                                        <div className="analytics-chart-block">
                                            {Object.entries(getRatingDistribution(idx)).reverse().map(([label, count], barIdx, arr) => {
                                                const max = Math.max(1, ...arr.map(([, v]) => v));
                                                const width = (count / max) * 100;
                                                return (
                                                    <div key={`rating-${idx}-${label}`} className="analytics-bar-row">
                                                        <span className="analytics-bar-label">{label} Star</span>
                                                        <div className="analytics-bar-track">
                                                            <div
                                                                className="analytics-bar-fill"
                                                                style={{ width: `${width}%`, background: ratingPalette[barIdx % ratingPalette.length] }}
                                                            />
                                                        </div>
                                                        <span className="analytics-bar-count">{count}</span>
                                                    </div>
                                                );
                                            })}
                                        </div>
                                    )}

                                    {q.type === 'mcq' && (
                                        <div className="analytics-chart-block">
                                            {(() => {
                                                const counts = getChoiceCounts(idx);
                                                const entries = Object.entries(counts);
                                                const max = Math.max(1, ...entries.map(([, v]) => v), 1);
                                                if (entries.length === 0) {
                                                    return <p className="analytics-empty-note">No choice responses yet.</p>;
                                                }
                                                return entries.map(([choice, count]) => (
                                                    <div key={`mcq-${idx}-${choice}`} className="analytics-bar-row">
                                                        <span className="analytics-bar-label">{choice}</span>
                                                        <div className="analytics-bar-track">
                                                            <div
                                                                className="analytics-bar-fill"
                                                                style={{ width: `${(count / max) * 100}%` }}
                                                            />
                                                        </div>
                                                        <span className="analytics-bar-count">{count}</span>
                                                    </div>
                                                ));
                                            })()}
                                        </div>
                                    )}

                                    {q.type === 'text' && (
                                        <div style={{ marginTop: '1rem', fontSize: '0.9rem', color: '#666' }}>
                                            <strong>Recent comments (last 3):</strong>
                                            <ul style={{ paddingLeft: '1.2rem', marginTop: '0.5rem' }}>
                                                {responses
                                                    .filter((r) => r.answers?.[idx])
                                                    .slice(-3)
                                                    .map((r) => {
                                                        const replyKey = `${r.id}-${idx}`;
                                                        const existingReply = r.adminReplies?.[idx];
                                                        return (
                                                            <li key={r.id} className="analytics-comment-item">
                                                                <p style={{ margin: '0 0 0.3rem' }}>{r.answers[idx]}</p>
                                                                {existingReply && (
                                                                    <>
                                                                        <p className="analytics-reply-text">
                                                                            Admin Reply: {existingReply}
                                                                        </p>
                                                                        {r.adminReplyUpdatedAt?.[idx] && (
                                                                            <p className="analytics-reply-meta">
                                                                                Updated: {formatDateTime(r.adminReplyUpdatedAt[idx])}
                                                                            </p>
                                                                        )}
                                                                    </>
                                                                )}
                                                                {activeReplyKey === replyKey ? (
                                                                    <div className="analytics-reply-form">
                                                                        <textarea
                                                                            className="input-field"
                                                                            rows="2"
                                                                            placeholder="Write your reply..."
                                                                            value={replyDrafts[replyKey] || ''}
                                                                            onChange={(e) => setReplyDrafts((prev) => ({ ...prev, [replyKey]: e.target.value }))}
                                                                        />
                                                                        <div style={{ display: 'flex', gap: '0.5rem', marginTop: '0.5rem' }}>
                                                                            <button
                                                                                type="button"
                                                                                className="btn btn-primary"
                                                                                onClick={() => handleReplySubmit(r.id, idx)}
                                                                            >
                                                                                Send Reply
                                                                            </button>
                                                                            <button
                                                                                type="button"
                                                                                className="btn btn-gold"
                                                                                onClick={() => setActiveReplyKey('')}
                                                                            >
                                                                                Cancel
                                                                            </button>
                                                                        </div>
                                                                    </div>
                                                                ) : (
                                                                    <button
                                                                        type="button"
                                                                        className="btn btn-gold"
                                                                        style={{ padding: '0.35rem 0.8rem', marginTop: '0.3rem' }}
                                                                        onClick={() => setActiveReplyKey(replyKey)}
                                                                    >
                                                                        {existingReply ? 'Edit Reply' : 'Reply'}
                                                                    </button>
                                                                )}
                                                            </li>
                                                        );
                                                    })}
                                            </ul>
                                        </div>
                                    )}
                                </div>
                            ))}
                            {!loading && surveyQuestions.length === 0 && (
                                <div className="glass-card" style={{ marginBottom: '1rem', background: 'rgba(0,0,0,0.02)' }}>
                                    <h4 style={{ margin: 0 }}>No Questions Found</h4>
                                    <p style={{ marginTop: '0.45rem' }}>
                                        This survey has no question list available yet, so analytics cannot be computed.
                                    </p>
                                </div>
                            )}
                        </div>
            </div>
        </div>
    );
};

export default Analytics;
