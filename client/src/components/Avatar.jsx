export default function Avatar({ src, name, size = 32 }) {
  const style = { width: size, height: size, fontSize: size / 2.2 };
  const letter = (name || "?")[0].toUpperCase();

  if (src) {
    return (
      <img
        className="avatar"
        src={src}
        alt={name || "avatar"}
        style={style}
        loading="lazy"
      />
    );
  }

  return (
    <span className="avatar avatar-fallback" style={style}>
      {letter}
    </span>
  );
}
