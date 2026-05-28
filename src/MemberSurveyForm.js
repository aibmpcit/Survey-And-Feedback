import React, { useState, useEffect } from 'react';
import { db } from './firebase';
import { ref, onValue, push, set } from 'firebase/database';
import { useAuth } from './AuthContext';
import { addNotification } from './notifications';

const normalizeQuestionType = (rawType) => {
    if (rawType === 'short-answer' || rawType === 'paragraph') return 'text';
    if (rawType === 'multiple-choice' || rawType === 'checkboxes' || rawType === 'dropdown' || rawType === 'multiple-choice-grid' || rawType === 'checkbox-grid') return 'mcq';
    if (rawType === 'linear-scale' || rawType === 'rating') return 'rating';
    if (rawType === 'date' || rawType === 'time') return 'text';
    return rawType;
};

const MemberSurveyForm = () => {
    const { currentUser } = useAuth();
    const [activeSurveys, setActiveSurveys] = useState([]);
    const [selectedSurvey, setSelectedSurvey] = useState(null);
    const [answers, setAnswers] = useState({});
    const [showQuickFeedback, setShowQuickFeedback] = useState(false);
    const [quickTopic, setQuickTopic] = useState('General Service');
    const [quickComment, setQuickComment] = useState('');
    const [recentComments, setRecentComments] = useState([]);
    const [statusMessage, setStatusMessage] = useState('');
    const [shareLinkNotice, setShareLinkNotice] = useState('');

    const formatDateTime = (isoValue) => {
        return new Date(isoValue).toLocaleString();
    };

    useEffect(() => {
        const surveysRef = ref(db, 'surveys');
        const unsubscribe = onValue(surveysRef, (snapshot) => {
            const data = snapshot.val();
            if (data) {
                const list = Object.keys(data)
                    .map(key => ({ id: key, ...data[key] }))
                    .filter(s => s.status === 'active');
                setActiveSurveys(list);
            } else {
                setActiveSurveys([]);
            }
        });
        return () => unsubscribe();
    }, []);

    useEffect(() => {
        const params = new URLSearchParams(window.location.search || '');
        const surveyId = params.get('survey') || params.get('surveyId') || '';
        if (!surveyId) {
            setShareLinkNotice('');
            return;
        }
        const match = activeSurveys.find((s) => s.id === surveyId);
        if (!match) {
            if (activeSurveys.length > 0) {
                setShareLinkNotice('This survey link is invalid or the survey is not active.');
            }
            return;
        }
        setShareLinkNotice('');
        setSelectedSurvey(match);
        setTimeout(() => {
            const formSection = document.getElementById('member-survey-form');
            if (formSection) formSection.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }, 80);
    }, [activeSurveys]);

    useEffect(() => {
        const commentsRef = ref(db, 'quickFeedback');
        const unsubscribe = onValue(commentsRef, (snapshot) => {
            const data = snapshot.val();
            if (!data) {
                setRecentComments([]);
                return;
            }
            const list = Object.keys(data)
                .map((key) => ({ id: key, ...data[key] }))
                .sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp))
                .slice(0, 4);
            setRecentComments(list);
        });
        return () => unsubscribe();
    }, []);

    useEffect(() => {
        const scrollToSurveyCard = (surveyId, attempts = 12) => {
            const card = document.getElementById(`member-survey-card-${surveyId}`);
            if (card) {
                card.scrollIntoView({ behavior: 'smooth', block: 'start' });
                return;
            }
            if (attempts > 0) setTimeout(() => scrollToSurveyCard(surveyId, attempts - 1), 100);
        };

        const onOpenSurveyDestination = (event) => {
            const surveyId = event.detail?.surveyId;
            if (!surveyId) return;
            setSelectedSurvey(null);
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

        const onOpenMemberSection = (event) => {
            const section = event.detail?.section;
            if (section === 'quick-feedback') {
                setShowQuickFeedback(true);
                scrollToSection('member-quick-feedback');
                return;
            }
            if (section === 'comments') {
                scrollToSection('member-comments');
                return;
            }
            if (section === 'surveys') {
                scrollToSection('member-surveys');
            }
        };

        window.addEventListener('openMemberSection', onOpenMemberSection);
        return () => window.removeEventListener('openMemberSection', onOpenMemberSection);
    }, []);

    const handleSubmit = async (e) => {
        e.preventDefault();
        const responsesRef = ref(db, 'responses');
        const newResponseRef = push(responsesRef);
        const surveyFilesRef = ref(db, 'surveyFiles');
        const newSurveyFileRef = push(surveyFilesRef);
        const submittedAt = new Date().toISOString();
        await set(newResponseRef, {
            surveyId: selectedSurvey.id,
            userId: currentUser.uid,
            answers,
            timestamp: submittedAt
        });
        await set(newSurveyFileRef, {
            surveyId: selectedSurvey.id,
            surveyTitle: selectedSurvey.title,
            userId: currentUser.uid,
            userEmail: currentUser.email || '',
            answers,
            timestamp: submittedAt
        });
        await addNotification({
            type: 'survey',
            message: `New survey file saved by ${currentUser.email || 'Member'}: ${selectedSurvey.title}`,
            userId: currentUser.uid,
            userEmail: currentUser.email || '',
            surveyId: selectedSurvey.id
        });
        setStatusMessage(`Survey submitted on ${formatDateTime(submittedAt)}.`);
        setSelectedSurvey(null);
        setAnswers({});
    };

    const handleQuickFeedback = async (e) => {
        e.preventDefault();
        if (!quickComment.trim()) return;
        const feedbackRef = ref(db, 'quickFeedback');
        const newFeedbackRef = push(feedbackRef);
        const sentAt = new Date().toISOString();
        await set(newFeedbackRef, {
            topic: quickTopic,
            comment: quickComment.trim(),
            userId: currentUser.uid,
            userEmail: currentUser.email || 'No email',
            timestamp: sentAt
        });
        await addNotification({
            type: 'comment',
            message: `Comment submitted: ${quickTopic}`,
            userId: currentUser.uid,
            userEmail: currentUser.email || ''
        });
        setQuickComment('');
        setQuickTopic('General Service');
        setShowQuickFeedback(false);
        setStatusMessage(`Comment sent on ${formatDateTime(sentAt)}.`);
    };

    if (selectedSurvey) {
        return (
                <div id="dashboard-content" className="container">
                    <button className="btn btn-gold" onClick={() => setSelectedSurvey(null)} style={{ marginBottom: '1rem' }}>&lt; Back to survey list</button>
                    <div id="member-survey-form" className="glass-card">
                        <h1>{selectedSurvey.title}</h1>
                        <p>{selectedSurvey.description}</p>
                        <p className="muted-copy">Please answer all questions honestly. Most surveys take about 2 to 4 minutes.</p>
                        <form onSubmit={handleSubmit} style={{ marginTop: '2rem' }}>
                        {selectedSurvey.questions.map((q, idx) => (
                            <div key={idx} style={{ marginBottom: '2rem', borderBottom: '1px solid #eee', paddingBottom: '1.5rem' }}>
                                <p><strong>{idx + 1}. {q.text}</strong></p>

                                {normalizeQuestionType(q.type) === 'rating' && (
                                    <div style={{ display: 'flex', gap: '1rem', marginTop: '0.8rem' }}>
                                        {[1, 2, 3, 4, 5].map(val => (
                                            <label key={val} style={{ cursor: 'pointer', display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
                                                <input
                                                    type="radio"
                                                    name={`q${idx}`}
                                                    value={val}
                                                    onChange={() => setAnswers({ ...answers, [idx]: val })}
                                                    required
                                                />
                                                <span style={{ fontSize: '0.8rem' }}>{val}</span>
                                            </label>
                                        ))}
                                    </div>
                                )}

                                {normalizeQuestionType(q.type) === 'mcq' && (
                                    <div style={{ marginTop: '0.8rem' }}>
                                        {q.options.map((opt, optIdx) => (
                                            <label key={optIdx} style={{ display: 'block', marginBottom: '0.5rem', cursor: 'pointer' }}>
                                                <input
                                                    type="radio"
                                                    name={`q${idx}`}
                                                    value={opt}
                                                    onChange={() => setAnswers({ ...answers, [idx]: opt })}
                                                    required
                                                /> {opt}
                                            </label>
                                        ))}
                                    </div>
                                )}

                                {normalizeQuestionType(q.type) === 'text' && (
                                    <textarea
                                        className="input-field"
                                        placeholder="Your specific feedback..."
                                        rows="3"
                                        onChange={(e) => setAnswers({ ...answers, [idx]: e.target.value })}
                                        required
                                    />
                                )}

                                {normalizeQuestionType(q.type) === 'file-upload' && (
                                    <div style={{ marginTop: '0.8rem' }}>
                                        <input
                                            type="file"
                                            className="input-field"
                                            onChange={(e) => {
                                                const file = e.target.files?.[0];
                                                setAnswers({
                                                    ...answers,
                                                    [idx]: file ? {
                                                        fileName: file.name,
                                                        fileSize: file.size,
                                                        fileType: file.type || ''
                                                    } : ''
                                                });
                                            }}
                                            required
                                        />
                                        {answers[idx]?.fileName && (
                                            <p className="muted-copy" style={{ margin: '0.45rem 0 0' }}>
                                                Selected file: {answers[idx].fileName}
                                            </p>
                                        )}
                                    </div>
                                )}
                            </div>
                        ))}
                        <button type="submit" className="btn btn-primary" style={{ width: '100%', marginTop: '1rem' }}>Submit Feedback</button>
                    </form>
                </div>
            </div>
        );
    }

    return (
        <div id="dashboard-content" className="container">
            <h1>Member Feedback Center</h1>
            <p>Your voice helps Barbaza Cooperative improve services, facilities, and member support.</p>
            {shareLinkNotice && (
                <p className="status-message status-error">{shareLinkNotice}</p>
            )}
            {statusMessage && (
                <p className="status-message status-success">{statusMessage}</p>
            )}

            <div id="member-quick-feedback" className="glass-card quick-feedback-card" style={{ marginTop: '1rem' }}>
                <h3>Quick Feedback</h3>
                <p className="muted-copy">Use this for concerns or suggestions that do not need a full survey.</p>
                <button className="btn btn-gold quick-feedback-toggle-btn" onClick={() => setShowQuickFeedback((prev) => !prev)} style={{ marginTop: '0.4rem' }}>
                    {showQuickFeedback ? 'Close Comment Form' : 'Send Quick Comment'}
                </button>
                {showQuickFeedback && (
                    <form className="quick-feedback-form" onSubmit={handleQuickFeedback}>
                        <select
                            className="input-field"
                            value={quickTopic}
                            onChange={(e) => setQuickTopic(e.target.value)}
                            required
                        >
                            <option>General Service</option>
                            <option>Loan Processing</option>
                            <option>Branch Facilities</option>
                            <option>Staff Assistance</option>
                            <option>Other</option>
                        </select>
                        <textarea
                            className="input-field"
                            rows="4"
                            placeholder="Type your comment here..."
                            value={quickComment}
                            onChange={(e) => setQuickComment(e.target.value)}
                            required
                        />
                        <button type="submit" className="btn btn-primary" style={{ marginTop: '0.8rem' }}>
                            Submit Comment
                        </button>
                    </form>
                )}
            </div>

            <div id="member-comments" style={{ marginTop: '1rem' }}>
                {recentComments.length > 0 ? (
                    <>
                        <h4 style={{ marginBottom: '0.6rem' }}>Latest Community Comments</h4>
                        {recentComments.map((item) => (
                            <div key={item.id} className="comment-item">
                                <p style={{ margin: 0 }}><strong>{item.topic}</strong></p>
                                <p style={{ margin: '0.35rem 0' }}>{item.comment}</p>
                                <p className="muted-copy" style={{ margin: 0, fontSize: '0.84rem' }}>
                                    {item.userEmail}
                                </p>
                            </div>
                        ))}
                    </>
                ) : (
                    <p className="muted-copy" style={{ marginTop: '0.4rem' }}>No recent comments yet.</p>
                )}
            </div>

            <div className="info-grid" style={{ marginTop: '1.2rem', marginBottom: '1.4rem' }}>
                <div className="glass-card info-card">
                    <h3>How It Works</h3>
                    <p>Select an active survey, complete each item, and submit once. Your responses are stored securely.</p>
                </div>
                <div className="glass-card info-card">
                    <h3>What To Share</h3>
                    <p>Focus on your recent branch experience, service quality, and practical suggestions for improvement.</p>
                </div>
                <div className="glass-card info-card">
                    <h3>Why It Matters</h3>
                    <p>Feedback from members directly guides cooperative decisions and service enhancements.</p>
                </div>
            </div>

            <div id="member-surveys" className="survey-grid" style={{ marginTop: '2rem', display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(300px, 1fr))', gap: '1.5rem' }}>
                {activeSurveys.length === 0 && (
                    <div className="glass-card" style={{ gridColumn: '1 / -1' }}>
                        <h3>No Active Surveys Right Now</h3>
                        <p>Please check back later. New surveys will appear here once administrators publish them.</p>
                    </div>
                )}
                {activeSurveys.map(s => (
                    <div id={`member-survey-card-${s.id}`} key={s.id} className="glass-card">
                        <h3>{s.title}</h3>
                        <p>{s.description}</p>
                        <button className="btn btn-primary" style={{ marginTop: '1rem' }} onClick={() => setSelectedSurvey(s)}>
                            Start Survey
                        </button>
                    </div>
                ))}
            </div>
        </div>
    );
};

export default MemberSurveyForm;
