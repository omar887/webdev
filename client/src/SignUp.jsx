import { useState } from "react";
import { useNavigate, Link } from "react-router-dom";
import api from "./api/axios";
import "./Auth.css";

function SignUp() {
    const [username, setUsername] = useState("");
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
        return "";
    }

    async function handleSubmit(e) {
        e.preventDefault();

        if (fieldError("username") || fieldError("email") || fieldError("password")) {
            setTouched({ username: true, email: true, password: true });
            return;
        }

        setError("");
        setLoading(true);
        try {
            await api.post("/api/auth/register", { username, email, password });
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
                        autoFocus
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
                        onClick={() => setShowPassword((s) => !s)}
                    >
                        {showPassword ? "Hide" : "Show"}
                    </button>
                </div>
                {touched.password && fieldError("password") && <p className="auth-field-error">{fieldError("password")}</p>}

                {error && <p className="auth-error">{error}</p>}

                <p className="auth-switch">
                    Already have an account? <Link to="/login">Log In</Link>
                </p>

                <button type="submit" disabled={loading}>
                    {loading ? "Signing Up..." : "Sign Up"}
                </button>
            </form>
        </div>
    );
}

export default SignUp;
