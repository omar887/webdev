import { useState } from "react";
import { useNavigate, Link } from "react-router-dom";
import { GoogleLogin } from "@react-oauth/google";
import api from "./api/axios";
import "./Auth.css";

function LogIn({ onClose }) {
    const [email, setEmail] = useState("");
    const [password, setPassword] = useState("");
    const [touched, setTouched] = useState({});
    const [showPassword, setShowPassword] = useState(false);
    const [error, setError] = useState("");
    const [loading, setLoading] = useState(false);
    const navigate = useNavigate();

    function markTouched(field) {
        setTouched((t) => ({ ...t, [field]: true }));
    }

    function fieldError(field) {
        if (field === "email") {
            if (!email) return "Please fill out this field.";
            if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return "Invalid email.";
        }
        if (field === "password") {
            if (!password) return "Please fill out this field.";
        }
        return "";
    }

    async function handleSubmit(e) {
        e.preventDefault();

        if (fieldError("email") || fieldError("password")) {
            setTouched({ email: true, password: true });
            return;
        }

        setError("");
        setLoading(true);
        try {
            await api.post("/auth/login", { email, password });
            if (onClose) window.location.reload();
            else navigate("/");
        } catch (err) {
            setError(err.response ? "Invalid email or password." : "Network error.");
        } finally {
            setLoading(false);
        }
    }

    return (
        <div className="auth-overlay" onClick={(e) => e.target === e.currentTarget && onClose?.()}>
            <form className="auth-form" onSubmit={handleSubmit} noValidate>
                <h1>Log In</h1>

                <div className="auth-field">
                    <input
                        type="email"
                        aria-label="Email"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        onBlur={() => markTouched("email")}
                    />
                    {!email && (
                        <span className="auth-placeholder">
                            Email <span className="auth-required">*</span>
                        </span>
                    )}
                </div>
                {touched.email && fieldError("email") && <p className="auth-field-error">{fieldError("email")}</p>}

                <div className="auth-field">
                    <input
                        type={showPassword ? "text" : "password"}
                        className="auth-password"
                        aria-label="Password"
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        onBlur={() => markTouched("password")}
                    />
                    {!password && (
                        <span className="auth-placeholder">
                            Password <span className="auth-required">*</span>
                        </span>
                    )}
                    <button
                        type="button"
                        className="auth-toggle"
                        onMouseDown={(e) => e.preventDefault()}
                        onPointerDown={() => setShowPassword(true)}
                        onPointerUp={() => setShowPassword(false)}
                        onPointerLeave={() => setShowPassword(false)}
                        onPointerCancel={() => setShowPassword(false)}
                    >
                        Show
                    </button>
                </div>
                {touched.password && fieldError("password") && <p className="auth-field-error">{fieldError("password")}</p>}

                {error && <p className="auth-error">{error}</p>}

                <p className="auth-switch">
                    Don't have an account? <Link to="/register">Sign Up</Link>
                </p>

                <button type="submit" disabled={loading}>
                    {loading ? "Logging In..." : "Log In"}
                </button>

                <p className="auth-or">OR</p>

                <div className="auth-google">
                    <GoogleLogin
                        theme="filled_black"
                        shape="pill"
                        text="continue_with"
                        onSuccess={async (r) => {
                            try {
                                const res = await api.post("/auth/google", { credential: r.credential });
                                if (res.data.isNew) navigate("/choose-username");
                                else if (onClose) window.location.reload();
                                else navigate("/");
                            } catch {
                                setError("Google log in failed.");
                            }
                        }}
                        onError={() => setError("Google log in failed.")}
                    />
                </div>
            </form>
        </div>
    );
}

export default LogIn;
