'use client';
import { useEffect, useRef } from 'react';

type Paper = { label: string; figures: number };
type Three = typeof import('three');

/**
 * The sign-in picture in 3D: the same papers pass through a glowing ring, turn green and fly on into the places. It draws
 * over the CSS picture (components/workspace/paper-flow.tsx), which stays the still frame for everyone it does not reach.
 * Three.js loads only on a wide screen that allows motion and can draw WebGL; time comes from the CSS animation, so the
 * places still light up as a paper lands. It rests while the tab is hidden and frees the GPU when the page goes.
 */
export function PaperFlow3D({ papers }: { papers: Paper[] }) {
    const anchor = useRef<HTMLSpanElement>(null);
    useEffect(() => {
        const track = anchor.current?.parentElement, root = track?.parentElement;
        if (!track || !root) return;
        const wide = matchMedia('(min-width: 1024px)'), moving = matchMedia('(prefers-reduced-motion: no-preference)');
        let stop: (() => void) | null = null, cancelled = false;
        let webgl: boolean | undefined;
        const allowed = () => wide.matches && moving.matches && (webgl ??= !!document.createElement('canvas').getContext('webgl2'));
        const sync = () => {
            // If WebGL fails after all, the CSS picture simply stays.
            if (allowed() && !stop) void start().then(s => { if (cancelled || !allowed()) s(); else stop = s; }, () => track.querySelectorAll('.paper-flow-canvas').forEach(c => c.remove()));
            else if (!allowed() && stop) { stop(); stop = null; }
        };
        async function start() {
            const THREE = await import('three');
            const [{ EffectComposer }, { RenderPass }, { UnrealBloomPass }, { OutputPass }] = await Promise.all([
                import('three/addons/postprocessing/EffectComposer.js'), import('three/addons/postprocessing/RenderPass.js'),
                import('three/addons/postprocessing/UnrealBloomPass.js'), import('three/addons/postprocessing/OutputPass.js'),
            ]);
            await document.fonts.ready;
            return draw(THREE, EffectComposer, RenderPass, UnrealBloomPass, OutputPass);
        }
        type Passes = [typeof import('three/addons/postprocessing/EffectComposer.js').EffectComposer, typeof import('three/addons/postprocessing/RenderPass.js').RenderPass,
            typeof import('three/addons/postprocessing/UnrealBloomPass.js').UnrealBloomPass, typeof import('three/addons/postprocessing/OutputPass.js').OutputPass];
        function draw(THREE: Three, ...[Composer, Render, Bloom, Output]: Passes) {
            const PAD = 24, CARD = { w: 140, h: 66 }, S = 3;
            // A fresh canvas each time: one whose context was let go cannot draw again.
            const canvas = document.createElement('canvas'); canvas.className = 'paper-flow-canvas'; canvas.setAttribute('aria-hidden', 'true');
            track!.prepend(canvas);
            const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'low-power' });
            renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
            const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(30, 1, 1, 4000);
            const composer = new Composer(renderer, new THREE.WebGLRenderTarget(1, 1, { samples: 4, type: THREE.HalfFloatType }));
            const bloom = new Bloom(new THREE.Vector2(1, 1), 0.4, 0.15, 0.85);
            composer.addPass(new Render(scene, camera)); composer.addPass(bloom); composer.addPass(new Output());

            // Colours come from the page's tokens, so the picture follows the theme.
            const tokens = () => { const s = getComputedStyle(track!), v = (n: string) => s.getPropertyValue(n).trim(); return { rail: v('--rail'), ink: v('--rail-ink'), mark: v('--rail-mark'), good: v('--rail-good') }; };
            let c = tokens();
            const font = getComputedStyle(document.body).fontFamily;

            const face = (paper: Paper, checked: boolean) => {
                const cv = document.createElement('canvas'); cv.width = CARD.w * S; cv.height = CARD.h * S;
                const g = cv.getContext('2d')!; g.scale(S, S);
                const ink = new THREE.Color(c.ink), body = new THREE.Color(c.rail).lerp(ink, 0.09);
                g.beginPath(); g.roundRect(0.5, 0.5, CARD.w - 1, CARD.h - 1, 10);
                g.fillStyle = `#${body.getHexString()}`; g.fill();
                g.lineWidth = 1; g.strokeStyle = checked ? c.good : `rgba(${ink.r * 255},${ink.g * 255},${ink.b * 255},0.22)`; g.stroke();
                g.fillStyle = c.ink; g.font = `600 11px ${font}`; g.textBaseline = 'top'; g.fillText(paper.label, 10, 10);
                if (checked) {
                    g.strokeStyle = c.good; g.lineWidth = 2; g.lineCap = 'round'; g.lineJoin = 'round';
                    g.beginPath(); g.moveTo(11, 47); g.lineTo(14, 50); g.lineTo(20, 43); g.stroke();
                    g.fillStyle = c.good; g.fillText(`${paper.figures} figures checked`, 26, 41);
                } else {
                    g.fillStyle = `rgba(${ink.r * 255},${ink.g * 255},${ink.b * 255},0.22)`;
                    [1, 0.78, 0.56].forEach((w, i) => { g.beginPath(); g.roundRect(10, 33 + i * 7, (CARD.w - 20) * w, 3, 1.5); g.fill(); });
                }
                const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
            };
            const plane = new THREE.PlaneGeometry(CARD.w, CARD.h);
            const cards = papers.map(paper => {
                const reading = new THREE.MeshBasicMaterial({ map: face(paper, false), transparent: true });
                const checked = new THREE.MeshBasicMaterial({ map: face(paper, true), transparent: true, opacity: 0, depthWrite: false });
                const group = new THREE.Group(), front = new THREE.Mesh(plane, checked); front.position.z = 0.2;
                group.add(new THREE.Mesh(plane, reading), front); scene.add(group);
                return { paper, group, reading, checked };
            });

            const ring = new THREE.Mesh(new THREE.TorusGeometry(64, 2.2, 32, 180), new THREE.MeshBasicMaterial({ color: c.mark }));
            const field = new THREE.Mesh(new THREE.CircleGeometry(62, 96), new THREE.MeshBasicMaterial({ color: c.mark, transparent: true, opacity: 0.05, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
            const portal = new THREE.Group(); portal.add(ring, field); portal.rotation.y = THREE.MathUtils.degToRad(62); scene.add(portal);

            // Sparks thrown off as a paper is checked, and a little dust drifting through the ring.
            const SPARKS = 64, DUST = 70, sparkAt = new Float32Array(SPARKS * 3), sparkVel = new Float32Array(SPARKS * 3), sparkBorn = new Float32Array(SPARKS).fill(-99);
            const sparkGeo = new THREE.BufferGeometry(); sparkGeo.setAttribute('position', new THREE.BufferAttribute(sparkAt, 3));
            const sparkMat = new THREE.PointsMaterial({ color: c.good, size: 2.2, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false });
            scene.add(new THREE.Points(sparkGeo, sparkMat));
            const dustAt = new Float32Array(DUST * 3), dustSeed = Float32Array.from({ length: DUST * 3 }, () => Math.random());
            const dustGeo = new THREE.BufferGeometry(); dustGeo.setAttribute('position', new THREE.BufferAttribute(dustAt, 3));
            const dustMat = new THREE.PointsMaterial({ color: c.mark, size: 1.4, transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending, depthWrite: false });
            scene.add(new THREE.Points(dustGeo, dustMat));

            let W = 0, H = 0;
            const place = { start: 0, ring: 0, end: 0, y: 0 };
            const resize = () => {
                const w = track!.clientWidth, h = track!.clientHeight; if (!w || !h) return;
                W = w + PAD * 2; H = h + PAD;
                renderer.setSize(W, H, false); composer.setSize(W, H); bloom.resolution.set(W, H);
                camera.aspect = W / H; camera.position.set(0, 0, (H / 2) / Math.tan(THREE.MathUtils.degToRad(15))); camera.updateProjectionMatrix();
                // Track pixels to world units, the same spots as the CSS picture: card 37 px down, ring at 44 per cent.
                const x = (px: number) => px + PAD - W / 2;
                place.y = H / 2 - (PAD + 37 + CARD.h / 2);
                place.start = x(CARD.w / 2); place.ring = x(0.44 * w); place.end = x(w - 196 + CARD.w / 2);
                portal.position.set(place.ring, place.y, 0);
            };
            const recolour = () => {
                c = tokens(); scene.background = new THREE.Color(c.rail);
                (ring.material as InstanceType<Three['MeshBasicMaterial']>).color.set(c.mark); (field.material as InstanceType<Three['MeshBasicMaterial']>).color.set(c.mark);
                sparkMat.color.set(c.good); dustMat.color.set(c.mark);
                for (const card of cards) { card.reading.map?.dispose(); card.checked.map?.dispose(); card.reading.map = face(card.paper, false); card.checked.map = face(card.paper, true); card.reading.needsUpdate = card.checked.needsUpdate = true; }
            };
            resize(); recolour();

            const clamp = (v: number) => Math.min(1, Math.max(0, v)), seg = (p: number, a: number, b: number) => clamp((p - a) / (b - a));
            const ease = (t: number) => t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;
            const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
            // The first CSS paper's own animation is the clock; the second paper is half a turn behind it.
            const clock = track!.querySelector('.paper-flow-first')?.getAnimations()[0];
            const lastPhase = cards.map(() => 0);
            let frame = 0, now = 0;

            const tick = (ms: number) => {
                frame = requestAnimationFrame(tick); now = ms / 1000;
                const base = clock?.effect?.getComputedTiming().progress ?? (now / 14) % 1;
                let glow = 0;
                cards.forEach((card, i) => {
                    const p = (base + i * 0.5) % 1, g = card.group;
                    let x = place.start, y = place.y, z = 0, turn = -0.42, size = 1, seen = 1;
                    if (p < 0.06) { seen = ease(seg(p, 0, 0.06)); x -= 16 * (1 - seen); }
                    else if (p < 0.14) y += Math.sin(now * 2) * 1.2;
                    else if (p < 0.26) { const t = ease(seg(p, 0.14, 0.26)); x = lerp(place.start, place.ring, t); turn = lerp(-0.42, 0, t); }
                    else if (p < 0.46) { x = place.ring; turn = 0; }
                    else if (p < 0.58) { const t = ease(seg(p, 0.46, 0.58)); x = lerp(place.ring, place.end, t); y += Math.sin(Math.PI * t) * 10; z = -90 * t; turn = 0.38 * t; size = 1 - 0.4 * t; seen = 1 - t; }
                    else seen = 0;
                    g.position.set(x, y, z); g.rotation.set(-0.06, turn, 0); g.scale.setScalar(size); g.visible = seen > 0.01;
                    card.reading.opacity = seen; card.checked.opacity = seen * (p < 0.58 ? ease(seg(p, 0.34, 0.38)) : 0);
                    glow = Math.max(glow, seg(p, 0.22, 0.28) * (1 - seg(p, 0.44, 0.5)));
                    // A burst as the code check passes.
                    if (lastPhase[i] < 0.36 && p >= 0.36) for (let k = 0; k < SPARKS; k++) {
                        sparkBorn[k] = now; const a = Math.random() * Math.PI * 2, v = 30 + Math.random() * 60;
                        sparkAt.set([place.ring + Math.cos(a) * 20, place.y + Math.sin(a) * 20, 0], k * 3);
                        sparkVel.set([Math.cos(a) * v, Math.sin(a) * v * 0.7, (Math.random() - 0.5) * 40], k * 3);
                    }
                    lastPhase[i] = p;
                });
                const age = now - (sparkBorn[0] ?? -99), dt = 1 / 60;
                for (let k = 0; k < SPARKS * 3; k++) { sparkAt[k] += sparkVel[k] * dt; sparkVel[k] *= 0.96; }
                sparkMat.opacity = clamp(1 - age / 1.1); sparkGeo.attributes.position.needsUpdate = true;
                for (let k = 0; k < DUST; k++) {
                    const s = dustSeed.subarray(k * 3, k * 3 + 3), span = W + 40;
                    dustAt.set([((s[0] * span + now * (6 + s[1] * 10)) % span) - span / 2, (s[1] - 0.5) * H * 0.9 + Math.sin(now * 0.6 + s[2] * 9) * 4, (s[2] - 0.5) * 160], k * 3);
                }
                dustGeo.attributes.position.needsUpdate = true;
                const ringMat = ring.material as InstanceType<Three['MeshBasicMaterial']>;
                ringMat.color.set(c.mark).multiplyScalar(1.3 + glow * 0.5);
                (field.material as InstanceType<Three['MeshBasicMaterial']>).opacity = glow * 0.06;
                portal.rotation.z = now * 0.15;
                composer.render();
            };

            const run = () => { cancelAnimationFrame(frame); if (document.visibilityState === 'visible') frame = requestAnimationFrame(tick); };
            const observer = new ResizeObserver(resize); observer.observe(track!);
            const themes = new MutationObserver(recolour); themes.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
            const scheme = matchMedia('(prefers-color-scheme: dark)'); scheme.addEventListener('change', recolour);
            document.addEventListener('visibilitychange', run);
            run(); root!.classList.add('paper-flow-depth');
            return () => {
                cancelAnimationFrame(frame);
                observer.disconnect(); themes.disconnect(); scheme.removeEventListener('change', recolour); document.removeEventListener('visibilitychange', run);
                scene.traverse(o => { const m = o as InstanceType<Three['Mesh']>; m.geometry?.dispose(); const mat = m.material as InstanceType<Three['MeshBasicMaterial']> | undefined; mat?.map?.dispose(); mat?.dispose(); });
                composer.dispose(); renderer.dispose(); renderer.forceContextLoss(); canvas.remove();
                if (!track!.querySelector('.paper-flow-canvas')) root!.classList.remove('paper-flow-depth');
            };
        }
        sync();
        wide.addEventListener('change', sync); moving.addEventListener('change', sync);
        return () => { cancelled = true; wide.removeEventListener('change', sync); moving.removeEventListener('change', sync); stop?.(); };
    }, [papers]);
    return <span ref={anchor} hidden />;
}
