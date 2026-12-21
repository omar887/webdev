import { useEffect, useState } from "react";

export default function Avatar({ src, name, size = 32 }) {
  const style = { width: size, height: size, fontSize: size / 2.2 };
  const isGif = src?.startsWith("data:image/gif");
  const [still, setStill] = useState(null);
  const [hover, setHover] = useState(false);

  useEffect(() => {
    if (!isGif) return;
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement("canvas");
      canvas.width = img.width;
      canvas.height = img.height;
      canvas.getContext("2d").drawImage(img, 0, 0);
      setStill(canvas.toDataURL("image/png"));
    };
    img.src = src;
  }, [src, isGif]);

  if (src) {
    return (
      <img
        className="avatar"
        src={isGif && !hover && still ? still : src}
        alt={name}
        style={style}
        onMouseEnter={() => setHover(true)}
        onMouseLeave={() => setHover(false)}
      />
    );
  }

  return (
    <span className="avatar avatar-fallback" style={style}>
      {name[0].toUpperCase()}
    </span>
  );
}
