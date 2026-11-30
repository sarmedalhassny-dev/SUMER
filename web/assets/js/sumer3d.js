/* SUMER 3D objects (Three.js r128): the Sumerian wheel, a cuneiform clay tablet and a ziggurat.
   Usage: <canvas data-3d="wheel|tablet|ziggurat"></canvas>. Falls back to the <img> inside the
   canvas' parent when WebGL is unavailable. */
(function () {
  "use strict";
  if (!window.THREE) return;
  const T = window.THREE;

  const GOLD = new T.MeshStandardMaterial({ color: 0xd9a64e, metalness: 0.85, roughness: 0.28 });
  const GOLD_DARK = new T.MeshStandardMaterial({ color: 0x9a6a26, metalness: 0.8, roughness: 0.4 });
  const CLAY = new T.MeshStandardMaterial({ color: 0xa06c3e, metalness: 0.05, roughness: 0.85 });
  const CLAY_DARK = new T.MeshStandardMaterial({ color: 0x6e4524, metalness: 0.05, roughness: 0.9 });
  const LAPIS = new T.MeshStandardMaterial({ color: 0x2a4c8c, metalness: 0.4, roughness: 0.35 });
  // Brand colours are sRGB; the renderer works in linear space.
  [GOLD, GOLD_DARK, CLAY, CLAY_DARK, LAPIS].forEach((m) => m.color.convertSRGBToLinear());

  // A cuneiform wedge: pyramid head + thin stem, pointing along +Y.
  function wedge(material, scale) {
    const g = new T.Group();
    const head = new T.Mesh(new T.ConeGeometry(0.18, 0.32, 3), material);
    head.rotation.z = Math.PI;
    head.position.y = 0.55;
    const stem = new T.Mesh(new T.CylinderGeometry(0.035, 0.02, 0.5, 8), material);
    stem.position.y = 0.2;
    g.add(head, stem);
    g.scale.setScalar(scale || 1);
    return g;
  }

  function buildWheel() {
    const g = new T.Group();
    const tire = new T.Mesh(new T.TorusGeometry(1.15, 0.13, 32, 96), GOLD);
    const inner = new T.Mesh(new T.TorusGeometry(0.98, 0.03, 16, 96), GOLD_DARK);
    g.add(tire, inner);
    for (let i = 0; i < 8; i++) {
      const w = wedge(GOLD, 1.45);
      w.rotation.z = (i * Math.PI) / 4;
      w.position.z = 0.02;
      g.add(w);
    }
    const hub = new T.Mesh(new T.CylinderGeometry(0.2, 0.2, 0.22, 48), GOLD);
    hub.rotation.x = Math.PI / 2;
    const cap = new T.Mesh(new T.CylinderGeometry(0.09, 0.09, 0.26, 32), LAPIS);
    cap.rotation.x = Math.PI / 2;
    g.add(hub, cap);
    g.userData.spin = (o, t) => {
      o.rotation.z = t * 0.35;
    };
    return g;
  }

  function buildTablet() {
    const g = new T.Group();
    const slab = new T.Mesh(new T.BoxGeometry(1.5, 1.95, 0.32, 4, 4, 1), CLAY);
    // Soften the slab a little so it reads as hand-made clay.
    const pos = slab.geometry.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), y = pos.getY(i);
      pos.setZ(i, pos.getZ(i) * (1 - 0.18 * (Math.abs(x) / 0.75) ** 2 - 0.12 * (Math.abs(y) / 0.975) ** 2));
    }
    slab.geometry.computeVertexNormals();
    g.add(slab);
    // Rows of pressed wedges.
    const rows = [0.62, 0.3, -0.02, -0.34, -0.66];
    rows.forEach((y, r) => {
      const count = 4 + (r % 2);
      for (let i = 0; i < count; i++) {
        const w = wedge(CLAY_DARK, 0.42);
        w.rotation.z = i % 3 === 0 ? Math.PI / 2 : Math.PI;
        w.position.set(-0.4 + i * (0.85 / (count - 1)) + (r % 2) * 0.04, y + 0.1, 0.15);
        g.add(w);
      }
      // engraved line between rows
      const line = new T.Mesh(new T.BoxGeometry(1.25, 0.018, 0.02), CLAY_DARK);
      line.position.set(0, y - 0.15, 0.15);
      g.add(line);
    });
    g.rotation.x = -0.22;
    g.userData.spin = (o, t) => {
      o.rotation.y = -0.45 + Math.sin(t * 0.6) * 0.35;
    };
    return g;
  }

  function buildZiggurat() {
    const g = new T.Group();
    const tiers = [
      [2.0, 0.34, 1.6],
      [1.55, 0.32, 1.22],
      [1.1, 0.3, 0.86],
      [0.62, 0.28, 0.5],
    ];
    let y = -0.7;
    tiers.forEach((t, i) => {
      const m = new T.Mesh(new T.BoxGeometry(t[0], t[1], t[2]), i === tiers.length - 1 ? GOLD : CLAY);
      m.position.y = y + t[1] / 2;
      y += t[1];
      g.add(m);
    });
    // Central stairway: a staircase climbing the front face to the top tier.
    const steps = 8, stepH = (y + 0.7) / steps, stepD = 0.085;
    for (let i = 0; i < steps; i++) {
      const h = (i + 1) * stepH;
      const s = new T.Mesh(new T.BoxGeometry(0.3, h, stepD), CLAY_DARK);
      s.position.set(0, -0.7 + h / 2, 0.8 + (steps - 1 - i) * stepD - (steps - 1) * stepD * 0.35);
      g.add(s);
    }
    const shrine = new T.Mesh(new T.BoxGeometry(0.3, 0.22, 0.3), LAPIS);
    shrine.position.y = y + 0.11;
    g.add(shrine);
    g.rotation.x = 0.35;
    g.userData.spin = (o, t) => {
      o.rotation.y = t * 0.3 + 0.6;
    };
    return g;
  }

  const BUILDERS = { wheel: buildWheel, tablet: buildTablet, ziggurat: buildZiggurat };
  const reduceMotion = window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches;

  function mount(canvas) {
    const kind = canvas.dataset["3d"];
    if (!BUILDERS[kind]) return;
    let renderer;
    try {
      renderer = new T.WebGLRenderer({ canvas, antialias: true, alpha: true, preserveDrawingBuffer: canvas.hasAttribute("data-static") });
    } catch (e) {
      return;
    }
    canvas.classList.add("is-live");
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.outputEncoding = T.sRGBEncoding;

    const scene = new T.Scene();
    const camera = new T.PerspectiveCamera(32, 1, 0.1, 50);
    camera.position.set(0, 0, 6.2);
    scene.add(new T.HemisphereLight(0xfff1d6, 0x1b2844, 0.75));
    const key = new T.DirectionalLight(0xffe2a8, 1.5);
    key.position.set(3, 4, 5);
    const rim = new T.DirectionalLight(0x6f8fd6, 0.9);
    rim.position.set(-4, -1, -3);
    const fill = new T.PointLight(0xd4a24c, 0.8, 20);
    fill.position.set(-2, 2, 4);
    scene.add(key, rim, fill);

    const obj = BUILDERS[kind]();
    const pivot = new T.Group();
    pivot.add(obj);
    scene.add(pivot);

    let tx = 0, ty = 0, visible = true, raf = 0;
    const host = canvas.closest("[data-3d-host]") || canvas;
    host.addEventListener("pointermove", (e) => {
      const r = host.getBoundingClientRect();
      tx = ((e.clientX - r.left) / r.width - 0.5) * 0.8;
      ty = ((e.clientY - r.top) / r.height - 0.5) * 0.6;
    });
    host.addEventListener("pointerleave", () => (tx = ty = 0));

    function resize() {
      const w = canvas.clientWidth, h = canvas.clientHeight;
      if (!w || !h) return;
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    }

    const start = performance.now();
    function frame(now) {
      const t = (now - start) / 1000;
      if (!reduceMotion) obj.userData.spin(obj, t);
      pivot.rotation.y += (tx - pivot.rotation.y) * 0.06;
      pivot.rotation.x += (ty - pivot.rotation.x) * 0.06;
      pivot.position.y = reduceMotion ? 0 : Math.sin(t * 1.2) * 0.05;
      renderer.render(scene, camera);
      if (visible && !reduceMotion) raf = requestAnimationFrame(frame);
    }

    resize();
    window.addEventListener("resize", resize);
    if ("IntersectionObserver" in window) {
      new IntersectionObserver((entries) => {
        visible = entries[0].isIntersecting;
        cancelAnimationFrame(raf);
        if (visible) raf = requestAnimationFrame(frame);
      }).observe(canvas);
    }
    raf = requestAnimationFrame(frame);
  }

  window.SUMER3D = { mount };
  document.querySelectorAll("canvas[data-3d]").forEach(mount);
})();
