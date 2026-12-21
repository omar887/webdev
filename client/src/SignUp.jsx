import { useState } from "react";
import { useNavigate, Link } from "react-router-dom";
import { GoogleLogin } from "@react-oauth/google";
import api from "./api/axios";
import "./Auth.css";

function SignUp() {
    const [username, setUsername] = useState("");
    const [email, setEmail] = useState("");
    const [password, setPassword] = useState("");
    const [confirmPassword, setConfirmPassword] = useState("");
    const [touched, setTouched] = useState({});
    const [error, setError] = useState("");
    const [loading, setLoading] = useState(false);
    const navigate = useNavigate();

    function markTouched(field) {
        setTouched((t) => ({ ...t, [field]: true }));
    }

    // same rules the server checks in /api/auth/register
    function fieldError(field) {
        if (field === "username") {
            if (!username) return "Please fill out this field.";
            if (!/^[A-Za-z0-9_]{3,20}$/.test(username)) return "Invalid username.";
        }
        if (field === "email") {
            if (!email) return "Please fill out this field.";
            if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return "Invalid email.";
        }
        if (field === "password") {
            if (!password) return "Please fill out this field.";
            if (password.length < 8 || password.length > 72) return "Invalid password.";
        }
        if (field === "confirmPassword") {
            if (!confirmPassword) return "Please fill out this field.";
            if (confirmPassword !== password) return "Passwords do not match.";
        }
        return "";
    }

    async function handleSubmit(e) {
        e.preventDefault();

        if (fieldError("username") || fieldError("email") || fieldError("password") || fieldError("confirmPassword")) {
            setTouched({ username: true, email: true, password: true, confirmPassword: true });
            return;
        }

        setError("");
        setLoading(true);
        try {
            await api.post("/auth/register", { username, email, password });
            navigate("/");
        } catch (err) {
            if (!err.response) setError("Network error.");
            else if (err.response.data?.error?.includes("taken")) setError("Username or email already taken.");
            else setError("Invalid username, email or password.");
        } finally {
            setLoading(false);
        }
    }

    return (
        <div className="auth-overlay">
            <form className="auth-form" onSubmit={handleSubmit} noValidate>
                <h1>Sign Up</h1>

                <div className="auth-field">
                    <input
                        type="text"
                        aria-label="Username"
                        value={username}
                        onChange={(e) => setUsername(e.target.value)}
                        onBlur={() => markTouched("username")}
                    />
                    {!username && (
                        <span className="auth-placeholder">
                            Username <span className="auth-required">*</span>
                        </span>
                    )}
                </div>
                {touched.username && fieldError("username") && <p className="auth-field-error">{fieldError("username")}</p>}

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
                        type="password"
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
                </div>
                {touched.password && fieldError("password") && <p className="auth-field-error">{fieldError("password")}</p>}

                <div className="auth-field">
                    <input
                        type="password"
                        aria-label="Confirm password"
                        value={confirmPassword}
                        onChange={(e) => setConfirmPassword(e.target.value)}
                        onBlur={() => markTouched("confirmPassword")}
                    />
                    {!confirmPassword && (
                        <span className="auth-placeholder">
                            Confirm password <span className="auth-required">*</span>
                        </span>
                    )}
                </div>
                {touched.confirmPassword && fieldError("confirmPassword") && <p className="auth-field-error">{fieldError("confirmPassword")}</p>}

                {error && <p className="auth-error">{error}</p>}

                <p className="auth-switch">
                    Already have an account? <Link to="/login">Log In</Link>
                </p>

                <button type="submit" disabled={loading}>
                    {loading ? "Signing Up..." : "Sign Up"}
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
                                navigate(res.data.isNew ? "/choose-username" : "/");
                            } catch {
                                setError("Google sign up failed.");
                            }
                        }}
                        onError={() => setError("Google sign up failed.")}
                    />
                </div>
            </form>
        </div>
    );
}

export default SignUp;
