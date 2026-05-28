import React, { useState } from 'react';
import { auth, db } from './firebase';
import { signInWithEmailAndPassword } from 'firebase/auth';
import { ref, get } from 'firebase/database';
import { addNotification } from './notifications';

const Login = () => {
    const [email, setEmail] = useState('');
    const [password, setPassword] = useState('');

    const roleContent = {
        member: {
            kicker: 'Member Portal',
            title: 'Member Survey and Feedback',
            copy: 'Share your experience, answer active surveys, and help improve cooperative services.'
        }
    };

    const handleSubmit = async (e) => {
        e.preventDefault();
        try {
            const credential = await signInWithEmailAndPassword(auth, email, password);
            const userRef = ref(db, 'users/' + credential.user.uid);
            const snapshot = await get(userRef);
            const actualRole = snapshot.exists() ? (snapshot.val()?.role || 'member') : 'member';

            await addNotification({
                type: 'login',
                message: `${actualRole === 'admin' ? 'Admin' : 'Member'} logged in.`,
                userId: credential.user.uid,
                userEmail: credential.user.email || email
            });

            alert(`${actualRole === 'admin' ? 'Admin' : 'Member'} login successful.`);
        } catch (err) {
            alert(err.message);
        }
    };

    return (
        <div className="auth-container">
            <div className="bg-orb orb-left" aria-hidden="true" />
            <div className="bg-orb orb-right" aria-hidden="true" />
            <div className="login-stage">
                <section className="login-form-card">
                    <h2>Login</h2>
                    <p className="social-copy">Use your email to continue</p>

                    <form onSubmit={handleSubmit}>
                        <div className="input-wrap">
                            <span className="input-icon" aria-hidden="true">@</span>
                            <input
                                type="email"
                                placeholder="Email"
                                className="input-field"
                                value={email}
                                onChange={(e) => setEmail(e.target.value)}
                                required
                            />
                        </div>
                        <div className="input-wrap">
                            <span className="input-icon" aria-hidden="true">#</span>
                            <input
                                type="password"
                                placeholder="Password"
                                className="input-field"
                                value={password}
                                onChange={(e) => setPassword(e.target.value)}
                                required
                            />
                        </div>
                        <button type="submit" className="btn btn-primary auth-submit">
                            Login
                        </button>
                    </form>
                </section>

                <section className="login-visual">
                    <p className="hero-kicker">{roleContent.member.kicker}</p>
                    <h1>{roleContent.member.title}</h1>
                    <p className="hero-copy">{roleContent.member.copy}</p>
                    <div className="visual-illustration" aria-hidden="true">
                        <img src="/logo.png" alt="Survey Hub Logo" className="visual-logo" />
                    </div>
                </section>
            </div>
        </div>
    );
};

export default Login;
