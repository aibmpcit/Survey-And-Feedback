import React, { useEffect, useState } from 'react';
import './App.css';
import { AuthProvider, useAuth } from './AuthContext';
import Login from './Login';
import AdminDashboard from './AdminDashboard';
import MemberSurveyForm from './MemberSurveyForm';
import PublicSurveyForm from './PublicSurveyForm';
import { auth, db } from './firebase';
import { ref, onValue } from 'firebase/database';
import { Button } from './components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from './components/ui/card';
import { Badge } from './components/ui/badge';
import dashboardBg from './assets/dashboard-bg.avif';

const WEATHER_CODE_LABELS = {
  0: 'Clear',
  1: 'Mainly clear',
  2: 'Partly cloudy',
  3: 'Overcast',
  45: 'Fog',
  48: 'Rime fog',
  51: 'Light drizzle',
  53: 'Drizzle',
  55: 'Dense drizzle',
  56: 'Freezing drizzle',
  57: 'Freezing drizzle',
  61: 'Light rain',
  63: 'Rain',
  65: 'Heavy rain',
  66: 'Freezing rain',
  67: 'Freezing rain',
  71: 'Light snow',
  73: 'Snow',
  75: 'Heavy snow',
  77: 'Snow grains',
  80: 'Rain showers',
  81: 'Rain showers',
  82: 'Heavy showers',
  85: 'Snow showers',
  86: 'Heavy snow showers',
  95: 'Thunderstorm',
  96: 'Thunderstorm hail',
  99: 'Thunderstorm hail'
};

const getWeatherLabel = (code) => WEATHER_CODE_LABELS[Number(code)] || 'Unknown';

const AppContent = () => {
  const MOBILE_SIDEBAR_BREAKPOINT = 980;
  const ADMIN_SECTION_ON_MOUNT_KEY = 'adminSectionOnMount';
  const VIEWED_FILES_STORAGE_KEY = 'surveyFilesViewedKeys';
  const HIDDEN_FILES_STORAGE_KEY = 'surveyFilesHiddenKeys';
  const DELETED_FILES_STORAGE_KEY = 'surveyFilesDeletedKeys';
  const { currentUser, isAdmin } = useAuth();
  const [publicSurveyId, setPublicSurveyId] = useState('');
  const [publishedSurveyCount, setPublishedSurveyCount] = useState(0);
  const [publishedSurveys, setPublishedSurveys] = useState([]);
  const [publishedSurveyPage, setPublishedSurveyPage] = useState(1);
  const [surveyFiles, setSurveyFiles] = useState([]);
  const [recycleBinCount, setRecycleBinCount] = useState(0);
  const [surveyQuestionTypesMap, setSurveyQuestionTypesMap] = useState({});
  const [showSidebar, setShowSidebar] = useState(true);
  const [showHomeScreen, setShowHomeScreen] = useState(true);
  const [liveClock, setLiveClock] = useState(() => new Date());
  const [weatherState, setWeatherState] = useState({ loading: true, error: '', data: null });
  const [, setSurveyFileStateTick] = useState(0);
  const [savedVideoFiles, setSavedVideoFiles] = useState([]);
  const [activeVideoIndex, setActiveVideoIndex] = useState(0);
  const [showRatingBreakdown, setShowRatingBreakdown] = useState(false);
  const [isMobileSidebar, setIsMobileSidebar] = useState(() => window.innerWidth <= MOBILE_SIDEBAR_BREAKPOINT);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search || '');
    const surveyId = (params.get('survey') || params.get('surveyId') || '').trim();
    setPublicSurveyId(surveyId);
  }, []);

  useEffect(() => {
    document.body.classList.remove('theme-dark');
    localStorage.setItem('themeMode', 'light');
  }, []);

  useEffect(() => {
    const syncSidebarViewportState = () => {
      const isMobile = window.innerWidth <= MOBILE_SIDEBAR_BREAKPOINT;
      setIsMobileSidebar(isMobile);
      if (isMobile) {
        setShowSidebar(false);
      } else {
        setShowSidebar(true);
      }
    };

    syncSidebarViewportState();
    window.addEventListener('resize', syncSidebarViewportState);
    return () => window.removeEventListener('resize', syncSidebarViewportState);
  }, []);


  useEffect(() => {
    const timerId = setInterval(() => setLiveClock(new Date()), 1000);
    return () => clearInterval(timerId);
  }, []);

  useEffect(() => {
    const refreshSurveyFileState = () => setSurveyFileStateTick((prev) => prev + 1);
    window.addEventListener('surveyFilesStateChanged', refreshSurveyFileState);
    window.addEventListener('focus', refreshSurveyFileState);
    return () => {
      window.removeEventListener('surveyFilesStateChanged', refreshSurveyFileState);
      window.removeEventListener('focus', refreshSurveyFileState);
    };
  }, []);

  useEffect(() => {
    let isActive = true;
    const abortController = new AbortController();
    const endpoint = 'https://api.open-meteo.com/v1/forecast?latitude=48.5444&longitude=-117.9050&current=temperature_2m,relative_humidity_2m,weather_code,wind_speed_10m&daily=temperature_2m_max,temperature_2m_min&timezone=auto';

    const fetchWeather = async () => {
      try {
        const response = await fetch(endpoint, { signal: abortController.signal });
        if (!response.ok) throw new Error('Weather request failed');
        const payload = await response.json();
        const current = payload?.current || {};
        const daily = payload?.daily || {};
        const nextData = {
          temp: Number(current.temperature_2m),
          humidity: Number(current.relative_humidity_2m),
          wind: Number(current.wind_speed_10m),
          condition: getWeatherLabel(current.weather_code),
          high: Number(daily.temperature_2m_max?.[0]),
          low: Number(daily.temperature_2m_min?.[0]),
          updatedAt: new Date().toISOString()
        };
        if (!isActive) return;
        setWeatherState({ loading: false, error: '', data: nextData });
      } catch (error) {
        if (!isActive || error?.name === 'AbortError') return;
        setWeatherState((prev) => ({
          loading: false,
          error: 'Weather unavailable right now.',
          data: prev.data
        }));
      }
    };

    fetchWeather();
    const refreshId = setInterval(fetchWeather, 10 * 60 * 1000);
    return () => {
      isActive = false;
      clearInterval(refreshId);
      abortController.abort();
    };
  }, []);

  useEffect(() => {
    if (!currentUser) {
      setSurveyFiles([]);
      return undefined;
    }

    const surveyFilesRef = ref(db, 'surveyFiles');
    const unsubscribe = onValue(surveyFilesRef, (snapshot) => {
      const data = snapshot.val();
      const files = data
        ? Object.keys(data)
            .map((key) => ({ id: key, ...data[key] }))
            .sort((a, b) => new Date(b.timestamp || 0) - new Date(a.timestamp || 0))
        : [];
      setSurveyFiles(files);
    });

    return () => unsubscribe();
  }, [currentUser]);

  useEffect(() => {
    if (!currentUser) {
      setSavedVideoFiles([]);
      return undefined;
    }

    const videoFilesRef = ref(db, 'videoFiles');
    const unsubscribe = onValue(videoFilesRef, (snapshot) => {
      const data = snapshot.val();
      if (!data) {
        setSavedVideoFiles([]);
        return;
      }
      const list = Object.keys(data)
        .map((key) => {
          const value = data[key];
          if (typeof value === 'string') {
            return { id: key, url: value };
          }
          if (value && typeof value === 'object') {
            return { id: key, ...value };
          }
          return { id: key };
        })
        .sort((a, b) => new Date(b.timestamp || b.createdAt || 0) - new Date(a.timestamp || a.createdAt || 0));
      setSavedVideoFiles(list);
    });

    return () => unsubscribe();
  }, [currentUser]);

  useEffect(() => {
    if (!currentUser) {
      setRecycleBinCount(0);
      return undefined;
    }

    const recycleRef = ref(db, 'recycleBinSurveyFiles');
    const unsubscribe = onValue(recycleRef, (snapshot) => {
      const data = snapshot.val();
      setRecycleBinCount(data ? Object.keys(data).length : 0);
    });

    return () => unsubscribe();
  }, [currentUser]);

  useEffect(() => {
    if (!currentUser) {
      setSurveyQuestionTypesMap({});
      setPublishedSurveyCount(0);
      setPublishedSurveys([]);
      return undefined;
    }

    const surveysRef = ref(db, 'surveys');
    const unsubscribe = onValue(surveysRef, (snapshot) => {
      const data = snapshot.val();
      if (!data) {
        setSurveyQuestionTypesMap({});
        setPublishedSurveyCount(0);
        setPublishedSurveys([]);
        return;
      }
      const allSurveys = Object.keys(data).map((key) => ({ id: key, ...data[key] }));
      const activeSurveys = allSurveys
        .filter((survey) => String(survey.status || '').toLowerCase() === 'active')
        .sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0));

      setPublishedSurveyCount(activeSurveys.length);
      const questionTypesMap = {};
      Object.keys(data).forEach((key) => {
        questionTypesMap[key] = (data[key]?.questions || []).map((question) => question?.type || '');
      });
      setSurveyQuestionTypesMap(questionTypesMap);
      setPublishedSurveys(activeSurveys);
    });

    return () => unsubscribe();
  }, [currentUser]);

  const handleLogout = async () => {
    try {
      await auth.signOut();
      alert('Logged out successfully.');
    } catch (error) {
      alert(error.message || 'Unable to log out right now.');
    }
  };

  const goToDashboard = () => {
    const target = document.getElementById('dashboard-content');
    if (target) {
      target.scrollIntoView({ behavior: 'smooth', block: 'start' });
      return;
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  useEffect(() => {
    if (!showRatingBreakdown) return undefined;
    const onKeyDown = (event) => {
      if (event.key === 'Escape') setShowRatingBreakdown(false);
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [showRatingBreakdown]);

  useEffect(() => {
    if (!showRatingBreakdown) return undefined;
    const previousBodyOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = previousBodyOverflow;
    };
  }, [showRatingBreakdown]);

  const ratingSourceFiles = isAdmin
    ? surveyFiles
    : surveyFiles.filter((entry) => entry?.userId && currentUser?.uid && entry.userId === currentUser.uid);

  const ratingBuckets = ratingSourceFiles.reduce((acc, entry) => {
    const answers = entry?.answers || {};
    const questionTypes = surveyQuestionTypesMap[entry?.surveyId] || [];
    Object.entries(answers).forEach(([qIndex, value]) => {
      if (questionTypes[Number(qIndex)] !== 'rating') return;
      const numeric = Number(value);
      if (Number.isInteger(numeric) && numeric >= 1 && numeric <= 5) {
        acc[numeric - 1] += 1;
      }
    });
    return acc;
  }, [0, 0, 0, 0, 0]);

  const totalRatingResponses = ratingBuckets.reduce((sum, item) => sum + item, 0);
  const averageRatingValue =
    totalRatingResponses === 0
      ? null
      : ratingBuckets.reduce((sum, count, idx) => sum + count * (idx + 1), 0) / totalRatingResponses;
  const ratingMaxBucket = Math.max(...ratingBuckets, 0);
  const ratingPercentages = ratingBuckets.map((count) =>
    totalRatingResponses === 0 ? 0 : Math.round((count / totalRatingResponses) * 100)
  );
  const ratingColors = ['#ff7a7a', '#ffb86b', '#ffd96a', '#8ddf96', '#58c4ff'];
  const overallRatingPieBackground = (() => {
    if (totalRatingResponses === 0) {
      return 'conic-gradient(#8fb3d4 0 100%)';
    }
    const colors = ['#ff7a7a', '#ffb86b', '#ffd96a', '#8ddf96', '#58c4ff'];
    let start = 0;
    const stops = ratingBuckets.map((count, index) => {
      const sweep = (count / totalRatingResponses) * 100;
      const end = Math.min(100, start + sweep);
      const stop = `${colors[index]} ${start.toFixed(2)}% ${end.toFixed(2)}%`;
      start = end;
      return stop;
    });
    return `conic-gradient(${stops.join(', ')})`;
  })();
  const liveTimeText = liveClock.toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit'
  });
  const liveDateText = liveClock.toLocaleDateString([], {
    weekday: 'long',
    year: 'numeric',
    month: 'long',
    day: 'numeric'
  });
  const weatherData = weatherState.data;

  const parseStoredKeyList = (storageKey) => {
    try {
      const raw = localStorage.getItem(storageKey);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  };

  const unviewedSurveyFileCount = (() => {
    const viewedKeys = new Set(parseStoredKeyList(VIEWED_FILES_STORAGE_KEY));
    const hiddenKeys = new Set(parseStoredKeyList(HIDDEN_FILES_STORAGE_KEY));
    const deletedKeys = new Set(parseStoredKeyList(DELETED_FILES_STORAGE_KEY));
    return surveyFiles.filter((file) => {
      const fileKey = `firebase:${file.id}`;
      return !viewedKeys.has(fileKey) && !hiddenKeys.has(fileKey) && !deletedKeys.has(fileKey);
    }).length;
  })();

  const resolveVideoSource = (item) => {
    if (!item) return '';
    const rawCandidates = [
      item.url,
      item.videoUrl,
      item.src,
      item.path,
      item.fileName,
      item.downloadURL,
      item.downloadUrl,
      item.publicUrl,
      item.secure_url,
      item.file?.url,
      item.file?.downloadURL,
      item.file?.path
    ];
    const raw = rawCandidates.find((value) => typeof value === 'string' && value.trim().length > 0) || '';
    const text = String(raw || '').trim().replace(/\\/g, '/');
    if (!text) return '';
    if (/^(https?:)?\/\//i.test(text)) return text;
    if (text.startsWith('/')) return `${process.env.PUBLIC_URL}${text}`;
    if (/^[^/]+\.(mp4|webm|ogg)$/i.test(text)) return `${process.env.PUBLIC_URL}/videoFiles/${text}`;
    return `${process.env.PUBLIC_URL}/${text}`;
  };

  const videoDisplaySources = (() => {
    const saved = savedVideoFiles
      .map((item) => resolveVideoSource(item))
      .filter((src) => Boolean(src));
    const fallback = [
      `${process.env.PUBLIC_URL}/videoFiles/b1a5881589877f18ac66eeadd359e3d0_720w.mp4`,
      `${process.env.PUBLIC_URL}/videoFiles/4f8aaed46863d2a8597eb89782f82314_t2.mp4`,
      `${process.env.PUBLIC_URL}/videoFiles/d8f79298af38152b09d4a406d2706784.mp4`,
      `${process.env.PUBLIC_URL}/videoFiles/f1ec6c707aefaf14785ff5a94155aa6a.mp4`,
      `${process.env.PUBLIC_URL}/videoFiles/50e18437e7a23aa56b0013656869b29e.mp4`
    ];
    return saved.length > 0 ? saved : fallback;
  })();

  const activeVideoSource = videoDisplaySources[Math.min(activeVideoIndex, videoDisplaySources.length - 1)] || '';

  useEffect(() => {
    setActiveVideoIndex((prev) => {
      if (videoDisplaySources.length === 0) return 0;
      return prev >= videoDisplaySources.length ? 0 : prev;
    });
  }, [videoDisplaySources.length]);

  const publishedSurveyPageSize = 10;
  const publishedSurveyTotalPages = Math.max(1, Math.ceil(publishedSurveys.length / publishedSurveyPageSize));
  const normalizedPublishedSurveyPage = Math.min(publishedSurveyPage, publishedSurveyTotalPages);
  const paginatedPublishedSurveys = publishedSurveys.slice(
    (normalizedPublishedSurveyPage - 1) * publishedSurveyPageSize,
    normalizedPublishedSurveyPage * publishedSurveyPageSize
  );

  useEffect(() => {
    if (publishedSurveyPage > publishedSurveyTotalPages) {
      setPublishedSurveyPage(publishedSurveyTotalPages);
    }
  }, [publishedSurveyPage, publishedSurveyTotalPages]);


  const openElementById = (id, attempts = 12) => {
    const el = document.getElementById(id);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      return;
    }
    if (attempts > 0) {
      setTimeout(() => openElementById(id, attempts - 1), 90);
    }
  };

  const openRecycleBinDashboard = () => {
    [0, 120, 280].forEach((delay) => {
      setTimeout(() => {
        window.dispatchEvent(new CustomEvent('openAdminSection', { detail: { section: 'recycle-bin' } }));
      }, delay);
    });
  };


  const sidebarQuickItems = [
    {
      key: 'home',
      icon: (
        <svg className="icon-svg" viewBox="0 0 24 24" aria-hidden="true">
          <path d="M12 3 3 10v10h6v-6h6v6h6V10l-9-7Z" fill="currentColor" />
        </svg>
      ),
      label: 'Dashboard',
      onClick: () => {
        setShowHomeScreen(true);
        window.dispatchEvent(new CustomEvent('openAdminSection', { detail: { section: 'home' } }));
        goToDashboard();
      },
    },
    {
      key: 'messages',
      icon: (
        <svg className="icon-svg" viewBox="0 0 24 24" aria-hidden="true">
          <path d="M7 2h7l5 5v13a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2Zm6 1.5V8h4.5L13 3.5ZM11 11v3H8v2h3v3h2v-3h3v-2h-3v-3h-2Z" fill="currentColor" />
        </svg>
      ),
      label: 'Create Survey',
      onClick: () => {
        sessionStorage.setItem(ADMIN_SECTION_ON_MOUNT_KEY, 'builder');
        setShowHomeScreen(false);
        [0, 120, 260].forEach((delay) => {
          setTimeout(() => {
            window.dispatchEvent(new CustomEvent('openAdminSection', { detail: { section: 'builder' } }));
          }, delay);
        });
      },
      adminOnly: true,
    },
    {
      key: 'published-surveys',
      icon: (
        <svg className="icon-svg" viewBox="0 0 24 24" aria-hidden="true">
          <path d="M6 3h9l3 3v15H6V3Zm8 1.5V7h2.5L14 4.5ZM8 10h2l1 1.2L13.6 8.6 15 10l-4 4-3-3V10Zm0 6h2l1 1.2 2.6-2.6L15 16l-4 4-3-3v-1Zm8-6h2v2h-2v-2Zm0 6h2v2h-2v-2Z" fill="currentColor" />
        </svg>
      ),
      label: 'Published Surveys',
      onClick: () => {
        setShowHomeScreen(false);
        window.dispatchEvent(new CustomEvent('openAdminSection', { detail: { section: 'surveys' } }));
      },
      adminOnly: true,
    },
    {
      key: 'group',
      icon: (
        <svg className="icon-svg" viewBox="0 0 24 24" aria-hidden="true">
          <path d="M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20Zm-1.1 13.9-3.2-3.2 1.4-1.4 1.8 1.8 4.1-4.1 1.4 1.4-5.5 5.5Z" fill="currentColor" />
        </svg>
      ),
      label: 'Answered Surveys',
      onClick: () => {
        setShowHomeScreen(false);
        window.dispatchEvent(new CustomEvent('openAdminSection', { detail: { section: 'files' } }));
      },
    },
    {
      key: 'analytics',
      icon: (
        <svg className="icon-svg" viewBox="0 0 24 24" aria-hidden="true">
          <path d="M4 20V8h3v12H4Zm6 0V4h3v16h-3Zm6 0v-9h3v9h-3Z" fill="currentColor" />
        </svg>
      ),
      label: 'Analytics',
      onClick: () => {
        setShowHomeScreen(false);
        window.dispatchEvent(new CustomEvent('openAdminSection', { detail: { section: 'analytics' } }));
      },
      adminOnly: true,
    },
  ];

  const sidebarUtilityItems = [];

  if (publicSurveyId) return <PublicSurveyForm surveyId={publicSurveyId} />;
  if (!currentUser) return <Login />;

  return (
    <div
      className="app-content-bg"
      onDragStart={(e) => e.preventDefault()}
      onDrop={(e) => e.preventDefault()}
    >
      <img className="dashboard-bg-image" src={dashboardBg} alt="" aria-hidden="true" />
      <div
        className={`app-shell ${showSidebar ? '' : 'sidebar-hidden'} ${isMobileSidebar && showSidebar ? 'mobile-sidebar-open' : ''}`}
      >
        {showSidebar && (
          <aside className={`glass-card system-sidebar ${isMobileSidebar ? 'system-sidebar-mobile' : ''}`}>
            <div className="sidebar-shell">
              <div className="sidebar-main">
                <div className="sidebar-head">
                  <img
                    src={`${process.env.PUBLIC_URL}/logo.png`}
                    alt="logo p"
                    className="sidebar-brand-logo"
                  />
                </div>
                <div className="sidebar-menu-list">
                  {sidebarQuickItems
                    .filter((item) => !item.adminOnly || isAdmin)
                    .map((item) => (
                      <button
                        key={item.key}
                        type="button"
                        className="sidebar-menu-item"
                        onClick={() => {
                          item.onClick();
                          if (isMobileSidebar) setShowSidebar(false);
                        }}
                        title={item.label}
                      >
                        {item.icon && <span className="sidebar-menu-icon" aria-hidden="true">{item.icon}</span>}
                        <span>{item.label}</span>
                      </button>
                    ))}
                </div>
                <div className="sidebar-menu-list sidebar-menu-list--secondary">
                  {sidebarUtilityItems.map((item) => (
                    <button
                      key={item.key}
                      type="button"
                      className="sidebar-menu-item"
                      onClick={() => {
                        item.onClick();
                        if (isMobileSidebar) setShowSidebar(false);
                      }}
                      title={item.label}
                    >
                      {item.icon && (
                        <span className="sidebar-menu-icon" aria-hidden="true">
                          {item.icon}
                        </span>
                      )}
                      <span>{item.label}</span>
                    </button>
                  ))}
                </div>
                <button
                  id="sidebar-logout"
                  className="sidebar-logout-btn"
                  onClick={() => {
                    handleLogout();
                    if (isMobileSidebar) setShowSidebar(false);
                  }}
                  title="Log Out"
                >
                  <span>Log Out</span>
                </button>
              </div>
            </div>
          </aside>
        )}
        {isMobileSidebar && showSidebar && (
          <button
            type="button"
            className="sidebar-mobile-backdrop"
            aria-label="Close sidebar menu"
            onClick={() => setShowSidebar(false)}
          />
        )}
        <main className="app-main-content">
          <div className="app-main-surface">
            <nav className="glass-card top-nav">
              <div className="top-nav-actions">
                {isMobileSidebar && (
                  <button
                    type="button"
                    className="sidebar-toggle-btn"
                    onClick={() => setShowSidebar((prev) => !prev)}
                    aria-label={showSidebar ? 'Hide sidebar menu' : 'Show sidebar menu'}
                    title={showSidebar ? 'Hide menu' : 'Show menu'}
                  >
                    <span className="sidebar-hamburger-icon" aria-hidden="true">
                      <span />
                      <span />
                      <span />
                    </span>
                    <span>{showSidebar ? 'Hide Menu' : 'Show Menu'}</span>
                  </button>
                )}
              </div>
            </nav>
            {(!isAdmin || showHomeScreen) && <section className="home-screen-showcase">
              <article className="home-phone home-phone-map">
                <div className="home-route-pill home-route-pill-animated" aria-label="Coop Trail animated background">
                  {isAdmin && (
                    <div className="home-submitted-badge" aria-label="Submitted Survey count">
                      <p className="home-submitted-label">Published Survey</p>
                      <button
                        type="button"
                        className="home-submitted-value-btn"
                        onClick={() => {
                          setShowHomeScreen(false);
                          window.dispatchEvent(new CustomEvent('openAdminSection', { detail: { section: 'surveys' } }));
                          openElementById('admin-published-surveys');
                        }}
                        title="Open published surveys"
                      >
                        {publishedSurveyCount}
                      </button>
                    </div>
                  )}
                </div>
                <div className="home-route-line" />
                <div className="home-location-pill home-weather-widget" aria-live="polite">
                  <p className="home-weather-title">Colville National Forest</p>
                  {weatherState.loading && !weatherData && (
                    <p className="home-weather-status">Loading weather...</p>
                  )}
                  {!weatherState.loading && !weatherData && (
                    <p className="home-weather-status">Weather data unavailable.</p>
                  )}
                  {weatherData && (
                    <>
                      <p className="home-weather-main">
                        {`${Math.round(weatherData.temp)} C | ${weatherData.condition}`}
                      </p>
                      <p className="home-weather-meta">
                        {`H ${Math.round(weatherData.high)} C | L ${Math.round(weatherData.low)} C`}
                      </p>
                      <p className="home-weather-meta">
                        {`Humidity ${Math.round(weatherData.humidity)}% | Wind ${Math.round(weatherData.wind)} km/h`}
                      </p>
                      {weatherState.error && (
                        <p className="home-weather-status">Showing last available update.</p>
                      )}
                    </>
                  )}
                </div>
                {isAdmin && (
                  <Card className="home-published-table-wrap border-white/30 bg-slate-950/45 text-white">
                    <CardHeader className="home-published-table-head p-0">
                      <CardTitle className="home-published-table-title">Published Surveys</CardTitle>
                      <Badge className="home-published-table-count">{publishedSurveyCount}</Badge>
                    </CardHeader>
                    <CardContent className="p-0">
                      <div className="home-published-table-scroll">
                        <table className="home-published-table">
                          <thead>
                            <tr>
                              <th>Title</th>
                              <th>Status</th>
                              <th>Date</th>
                            </tr>
                          </thead>
                          <tbody>
                            {paginatedPublishedSurveys.length === 0 && (
                              <tr>
                                <td colSpan={3}>No published surveys yet.</td>
                              </tr>
                            )}
                            {paginatedPublishedSurveys.map((survey) => (
                              <tr key={survey.id}>
                                <td>{survey.title || 'Untitled Survey'}</td>
                                <td>{survey.status || 'active'}</td>
                                <td>{new Date(survey.createdAt || '').toLocaleDateString()}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </CardContent>
                    <div className="home-published-pagination">
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        className="btn btn-gold"
                        disabled={normalizedPublishedSurveyPage <= 1}
                        onClick={() => setPublishedSurveyPage((prev) => Math.max(1, prev - 1))}
                      >
                        Prev
                      </Button>
                      <span>{`Page ${normalizedPublishedSurveyPage} of ${publishedSurveyTotalPages}`}</span>
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        className="btn btn-gold"
                        disabled={normalizedPublishedSurveyPage >= publishedSurveyTotalPages}
                        onClick={() => setPublishedSurveyPage((prev) => Math.min(publishedSurveyTotalPages, prev + 1))}
                      >
                        Next
                      </Button>
                    </div>
                  </Card>
                )}
              </article>
              <article className="home-phone home-phone-tour">
                <div className="home-image-box">
                  <video
                    key={activeVideoSource}
                    className="home-image-box-preview"
                    src={activeVideoSource}
                    autoPlay
                    loop
                    muted
                    playsInline
                  />
                </div>
                <div className="home-hero-copy">
                  <h3 className="home-notification-title">
                    <span>Notification</span>
                    <button
                      type="button"
                      className="home-notification-count-btn"
                      onClick={() => {
                        if (!isAdmin) return;
                        sessionStorage.setItem(ADMIN_SECTION_ON_MOUNT_KEY, 'files');
                        setShowHomeScreen(false);
                        [0, 120, 260].forEach((delay) => {
                          setTimeout(() => {
                            window.dispatchEvent(new CustomEvent('openAdminSection', { detail: { section: 'files' } }));
                          }, delay);
                        });
                        setTimeout(() => openElementById('survey-files-section'), 120);
                      }}
                      title="Open answered survey files"
                    >
                      {unviewedSurveyFileCount}
                    </button>
                  </h3>
                </div>
                <div className="home-tour-tabs">
                  <button
                    type="button"
                    className="home-tab home-tab-hotels active"
                    onClick={() => {
                      if (!isAdmin) return;
                      setShowHomeScreen(false);
                      openRecycleBinDashboard();
                    }}
                    title="Open recycle bin"
                  >
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.45rem' }}>
                      <span
                        style={{
                          width: '22px',
                          height: '22px',
                          borderRadius: '7px',
                          display: 'inline-flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          background: 'rgba(0, 0, 0, 0.14)',
                          border: '1px solid rgba(255, 255, 255, 0.32)'
                        }}
                      >
                        <svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true" focusable="false">
                          <path d="M9 3h6l1 2h4v2H4V5h4l1-2Zm-2 6h10l-1 10H8L7 9Zm3 2v6h2v-6h-2Zm4 0v6h2v-6h-2Z" fill="#ffffff" />
                        </svg>
                      </span>
                      {`Recycle Bin (${recycleBinCount})`}
                    </span>
                  </button>
                  <button
                    type="button"
                    className="home-tab home-tab-restaurants home-tab-change-display"
                    onClick={() => {
                      setActiveVideoIndex((prev) => (prev + 1) % Math.max(videoDisplaySources.length, 1));
                    }}
                    title="Change video display"
                  >
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.3rem' }}>
                      <svg viewBox="0 0 24 24" width="12" height="12" aria-hidden="true" focusable="false">
                        <path d="M12 4a8 8 0 0 1 7.6 5.5h-2.2A6 6 0 1 0 18 12h-3l4.2-4.2L23.4 12h-3.2A8 8 0 1 1 12 4Z" fill="currentColor" />
                      </svg>
                      Change Display
                    </span>
                  </button>
                </div>
                <div className="home-tour-cards">
                  <div className="home-tour-card home-tour-card-clock">
                    <div className="home-clock-panel">
                      <p className="home-clock-label">Current Time</p>
                      <p className="home-clock-time">{liveTimeText}</p>
                      <p className="home-clock-date">{liveDateText}</p>
                    </div>
                  </div>
                  <button
                    type="button"
                    className="home-tour-card home-tour-card-ratings home-tour-card-button home-tour-card-ratings-button"
                    onClick={() => setShowRatingBreakdown(true)}
                    title="View rating breakdown"
                  >
                    <div
                      className="home-total-rating-image"
                      aria-label="Overall rating pie chart"
                      role="img"
                      style={{ backgroundImage: overallRatingPieBackground }}
                    >
                      <div className="home-total-rating-center">
                        <p>{totalRatingResponses === 0 ? '0%' : `${Math.max(...ratingPercentages)}%`}</p>
                        <small>Top share</small>
                      </div>
                    </div>
                    <div className="home-rating-overlay">
                      <p className="home-rating-title">Overall Rating</p>
                      <p className="home-rating-subtitle">
                        {isAdmin ? 'Based on submitted survey files' : 'Based on surveys you answered'}
                      </p>
                      <p className="home-rating-breakdown">
                        1★ {ratingBuckets[0]} | 2★ {ratingBuckets[1]} | 3★ {ratingBuckets[2]} | 4★ {ratingBuckets[3]} | 5★ {ratingBuckets[4]}
                      </p>
                      <p className="home-rating-breakdown">
                        1★ {ratingPercentages[0]}% | 2★ {ratingPercentages[1]}% | 3★ {ratingPercentages[2]}% | 4★ {ratingPercentages[3]}% | 5★ {ratingPercentages[4]}%
                      </p>
                      <div className="home-rating-legend">
                        {[1, 2, 3, 4, 5].map((value) => (
                          <span key={`legend-${value}`} className="home-rating-legend-item">
                            <span
                              className="home-rating-legend-dot"
                              style={{ backgroundColor: ratingColors[value - 1] }}
                              aria-hidden="true"
                            />
                            {value}★ {ratingPercentages[value - 1]}%
                          </span>
                        ))}
                      </div>
                    </div>
                    <p className="home-mini-chart-total">
                      {totalRatingResponses === 0
                        ? 'No ratings yet'
                        : `Total ratings: ${totalRatingResponses}${averageRatingValue ? ` • Avg ${averageRatingValue.toFixed(2)} / 5` : ''}`}
                    </p>
                  </button>
                </div>
              </article>
            </section>}

            {showRatingBreakdown && (
              <div
                className="rating-fullscreen"
                role="dialog"
                aria-modal="true"
                aria-label="Rating breakdown"
                onMouseDown={(event) => {
                  if (event.target === event.currentTarget) setShowRatingBreakdown(false);
                }}
              >
                <div className="rating-fullscreen-card">
                  <div className="rating-fullscreen-head">
                    <div>
                      <p className="rating-fullscreen-title">Rating Breakdown</p>
                      <p className="rating-fullscreen-subtitle">
                        {isAdmin ? 'All submitted survey files' : 'Surveys you answered'}
                      </p>
                    </div>
                    <button
                      type="button"
                      className="btn btn-secondary rating-close-btn"
                      onClick={() => setShowRatingBreakdown(false)}
                      aria-label="Close rating breakdown"
                    >
                      Close
                    </button>
                  </div>

                  <div className="rating-summary-row">
                    <div className="rating-summary-pill">
                      <span className="rating-summary-label">Total ratings</span>
                      <span className="rating-summary-value">{totalRatingResponses}</span>
                    </div>
                    <div className="rating-summary-pill">
                      <span className="rating-summary-label">Average</span>
                      <span className="rating-summary-value">
                        {averageRatingValue ? `${averageRatingValue.toFixed(2)} / 5` : '—'}
                      </span>
                    </div>
                  </div>

                  {totalRatingResponses === 0 ? (
                    <div className="rating-empty-state">
                      <p style={{ margin: 0, fontWeight: 800 }}>No rating answers yet.</p>
                      <p style={{ margin: '0.25rem 0 0' }} className="muted-copy">
                        Submit a survey with rating questions to see the graph here.
                      </p>
                    </div>
                  ) : (
                    <div className="rating-bars" aria-label="Rating bar graph">
                      {[5, 4, 3, 2, 1].map((value) => {
                        const count = ratingBuckets[value - 1] || 0;
                        const widthPct = ratingMaxBucket === 0 ? 0 : Math.round((count / ratingMaxBucket) * 100);
                        return (
                          <div key={value} className="rating-bar-row">
                            <div className="rating-bar-label">
                              {value}
                              {'\u2605'}
                            </div>
                            <div className="rating-bar-track" aria-hidden="true">
                              <div className="rating-bar-fill" style={{ width: `${widthPct}%` }} />
                            </div>
                            <div className="rating-bar-count">{count}</div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            )}
            {isAdmin ? (!showHomeScreen && <AdminDashboard />) : <MemberSurveyForm />}
          </div>
        </main>
      </div>
    </div>
  );
};

function App() {
  return (
    <AuthProvider>
      <AppContent />
    </AuthProvider>
  );
}

export default App;



