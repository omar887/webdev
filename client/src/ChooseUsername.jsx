import { useState } from "react";
import { useNavigate } from "react-router-dom";
import api from "./api/axios";
import "./Auth.css";

function ChooseUsername() {
    const [username, setUsername] = useState("");
    const [touched, setTouched] = useState(false);
    const [error, setError] = useState("");
    const [loading, setLoading] = useState(false);
    const navigate = useNavigate();

    function fieldError() {
        if (!username) return "Please fill out this field.";
        if (!/^[A-Za-z0-9_]{3,20}$/.test(username)) return "Invalid username.";
        return "";
    }

    async function handleSubmit(e) {
        e.preventDefault();

        if (fieldError()) {
            setTouched(true);
            return;
        }

        setError("");
        setLoading(true);
        try {
            await api.patch("/users/me/username", { username });
            navigate("/");
        } catch (err) {
            if (!err.response) setError("Network error.");
            else if (err.response.data?.error?.includes("taken")) setError("Username already taken.");
            else setError("Invalid username.");
        } finally {
            setLoading(false);
        }
    }

    return (
        <div className="auth-overlay">
            <form className="auth-form" onSubmit={handleSubmit} noValidate>
                <h1>Choose a Username</h1>

                <div className="auth-field">
                    <input
                        type="text"
                        aria-label="Username"
                        value={username}
                        onChange={(e) => setUsername(e.target.value)}
                        onBlur={() => setTouched(true)}
                        autoFocus
                    />
                    {!username && (
                        <span className="auth-placeholder">
                            Username <span className="auth-required">*</span>
                        </span>
                    )}
                </div>
                {touched && fieldError() && <p className="auth-field-error">{fieldError()}</p>}

                {error && <p className="auth-error">{error}</p>}

                <button type="submit" disabled={loading}>
                    {loading ? "Saving..." : "Continue"}
                </button>
            </form>
        </div>
    );
}

export default ChooseUsername;
