import React, { useEffect, useMemo, useState } from 'react';
import { db } from './firebase';
import { ref, get, push, set } from 'firebase/database';
import { addNotification } from './notifications';

const normalizeQuestionType = (rawType) => {
  if (rawType === 'short-answer' || rawType === 'paragraph') return 'text';
  if (rawType === 'multiple-choice' || rawType === 'checkboxes' || rawType === 'dropdown' || rawType === 'multiple-choice-grid' || rawType === 'checkbox-grid') return 'mcq';
  if (rawType === 'linear-scale' || rawType === 'rating') return 'rating';
  if (rawType === 'date' || rawType === 'time') return 'text';
  return rawType;
};

const PublicSurveyForm = ({ surveyId }) => {
  const [survey, setSurvey] = useState(null);
  const [answers, setAnswers] = useState({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [statusMessage, setStatusMessage] = useState('');
  const [respondentName, setRespondentName] = useState('');
  const [respondentEmail, setRespondentEmail] = useState('');

  const safeSurveyId = useMemo(() => String(surveyId || '').trim(), [surveyId]);

  useEffect(() => {
    let mounted = true;

    const loadSurvey = async () => {
      if (!safeSurveyId) {
        setError('Survey link is invalid.');
        setLoading(false);
        return;
      }
      try {
        const surveyRef = ref(db, `surveys/${safeSurveyId}`);
        const snapshot = await get(surveyRef);
        if (!mounted) return;
        if (!snapshot.exists()) {
          setError('Survey not found.');
          setLoading(false);
          return;
        }
        const value = snapshot.val();
        if (value?.status && value.status !== 'active') {
          setError('This survey is not active.');
          setLoading(false);
          return;
        }
        setSurvey({ id: safeSurveyId, ...value });
        setLoading(false);
      } catch (_) {
        if (!mounted) return;
        setError('Unable to load survey right now.');
        setLoading(false);
      }
    };

    loadSurvey();
    return () => {
      mounted = false;
    };
  }, [safeSurveyId]);

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (!survey) return;

    try {
      const submittedAt = new Date().toISOString();
      const responsesRef = ref(db, 'responses');
      const surveyFilesRef = ref(db, 'surveyFiles');
      const responseRef = push(responsesRef);
      const fileRef = push(surveyFilesRef);
      const userEmail = respondentEmail.trim();
      const userName = respondentName.trim();

      await set(responseRef, {
        surveyId: survey.id,
        userId: 'public',
        userEmail,
        userName,
        answers,
        timestamp: submittedAt,
        source: 'public-link'
      });

      await set(fileRef, {
        surveyId: survey.id,
        surveyTitle: survey.title || '',
        userId: 'public',
        userEmail,
        userName,
        answers,
        timestamp: submittedAt,
        source: 'public-link'
      });

      try {
        await addNotification({
          type: 'survey',
          message: `New survey file saved by ${userEmail || userName || 'Public user'}: ${survey.title || 'Untitled Survey'}`,
          userId: 'public',
          userEmail,
          surveyId: survey.id
        });
      } catch (_) {
        // Keep submission successful even if notification write fails.
      }

      setStatusMessage('Response submitted successfully.');
      setAnswers({});
      setRespondentName('');
      setRespondentEmail('');
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (_) {
      setStatusMessage('Unable to submit right now. Please try again.');
    }
  };

  if (loading) {
    return (
      <div id="dashboard-content" className="container">
        <div className="glass-card">
          <h2 style={{ marginTop: 0 }}>Loading survey…</h2>
        </div>
      </div>
    );
  }

  if (error || !survey) {
    return (
      <div id="dashboard-content" className="container">
        <div className="glass-card">
          <h2 style={{ marginTop: 0 }}>Survey Unavailable</h2>
          <p className="muted-copy" style={{ marginBottom: 0 }}>{error || 'This survey cannot be opened.'}</p>
        </div>
      </div>
    );
  }

  return (
    <div id="dashboard-content" className="container">
      {statusMessage && <p className="status-message status-success">{statusMessage}</p>}
      <div className="glass-card" style={{ maxWidth: 760, margin: '0 auto' }}>
        <h1 style={{ marginTop: 0 }}>{survey.title}</h1>
        <p className="muted-copy">{survey.description || 'Please answer all required questions and submit once.'}</p>
        <form onSubmit={handleSubmit} style={{ marginTop: '1.4rem' }}>
          <div style={{ marginBottom: '1.2rem' }}>
            <label style={{ display: 'block', marginBottom: '0.35rem' }}>Name (optional)</label>
            <input
              type="text"
              className="input-field"
              value={respondentName}
              onChange={(event) => setRespondentName(event.target.value)}
              placeholder="Your name"
            />
          </div>
          <div style={{ marginBottom: '1.5rem' }}>
            <label style={{ display: 'block', marginBottom: '0.35rem' }}>Email (optional)</label>
            <input
              type="email"
              className="input-field"
              value={respondentEmail}
              onChange={(event) => setRespondentEmail(event.target.value)}
              placeholder="you@example.com"
            />
          </div>

          {(survey.questions || []).map((question, index) => (
            <div key={index} style={{ marginBottom: '2rem', borderBottom: '1px solid #eee', paddingBottom: '1.3rem' }}>
              <p><strong>{index + 1}. {question.text}</strong></p>

              {normalizeQuestionType(question.type) === 'rating' && (
                <div style={{ display: 'flex', gap: '0.9rem', marginTop: '0.7rem', flexWrap: 'wrap' }}>
                  {[1, 2, 3, 4, 5].map((value) => (
                    <label key={value} style={{ cursor: 'pointer', display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
                      <input
                        type="radio"
                        name={`q${index}`}
                        value={value}
                        checked={String(answers[index] || '') === String(value)}
                        onChange={() => setAnswers({ ...answers, [index]: value })}
                        required
                      />
                      <span style={{ fontSize: '0.8rem' }}>{value}</span>
                    </label>
                  ))}
                </div>
              )}

              {normalizeQuestionType(question.type) === 'mcq' && (
                <div style={{ marginTop: '0.7rem' }}>
                  {(question.options || []).map((option, optionIndex) => (
                    <label key={optionIndex} style={{ display: 'block', marginBottom: '0.5rem', cursor: 'pointer' }}>
                      <input
                        type="radio"
                        name={`q${index}`}
                        value={option}
                        checked={String(answers[index] || '') === String(option)}
                        onChange={() => setAnswers({ ...answers, [index]: option })}
                        required
                      /> {option}
                    </label>
                  ))}
                </div>
              )}

              {normalizeQuestionType(question.type) === 'text' && (
                <textarea
                  className="input-field"
                  placeholder="Your answer..."
                  rows="3"
                  value={answers[index] || ''}
                  onChange={(event) => setAnswers({ ...answers, [index]: event.target.value })}
                  required
                />
              )}

              {normalizeQuestionType(question.type) === 'file-upload' && (
                <div style={{ marginTop: '0.7rem' }}>
                  <input
                    type="file"
                    className="input-field"
                    onChange={(event) => {
                      const file = event.target.files?.[0];
                      setAnswers({
                        ...answers,
                        [index]: file ? {
                          fileName: file.name,
                          fileSize: file.size,
                          fileType: file.type || ''
                        } : ''
                      });
                    }}
                    required
                  />
                  {answers[index]?.fileName && (
                    <p className="muted-copy" style={{ marginTop: '0.45rem', marginBottom: 0 }}>
                      Selected file: {answers[index].fileName}
                    </p>
                  )}
                </div>
              )}
            </div>
          ))}

          <button type="submit" className="btn btn-primary">Submit</button>
        </form>
      </div>
    </div>
  );
};

export default PublicSurveyForm;
