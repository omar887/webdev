export default function Avatar({ src, name, size = 32 }) {
  const style = { width: size, height: size, fontSize: size / 2.2 };

  if (src) {
    return <img className="avatar" src={src} alt={name} style={style} />;
  }

  return (
    <span className="avatar avatar-fallback" style={style}>
      {name[0].toUpperCase()}
    </span>
  );
}
