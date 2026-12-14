const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(75, window.innerWidth / window.innerHeight, 0.1, 1000);
const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
document.getElementById('canvas-container').appendChild(renderer.domElement);

function handleResize(){
    const cont = document.getElementById('canvas-container');
    const width= cont.clientWidth;
    const height= cont.clientHeight;

    camera.aspect= width/height;
    if(width<768){
        camera.position.z=12;
    } else{
        camera.position.z= 8;
    }
    camera.updateProjectionMatrix();
    renderer.setSize(width,height);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
}

window.addEventListener('resize', handleResize);
handleResize();

// --- 2. MAGICAL BACKGROUND PARTICLES ---
const particlesGeometry = new THREE.BufferGeometry();
const particlesCount = 3500;
const posArray = new Float32Array(particlesCount * 3);

for(let i = 0; i < particlesCount * 3; i++) {
    posArray[i] = (Math.random() - 0.5) * 90;
}

particlesGeometry.setAttribute('position', new THREE.BufferAttribute(posArray, 3));
const particlesMaterial = new THREE.PointsMaterial({
    size: 0.12,
    color: 0x00ffcc,
    transparent: true,
    opacity: 0.9,
    blending: THREE.AdditiveBlending
});
const particlesMesh = new THREE.Points(particlesGeometry, particlesMaterial);
scene.add(particlesMesh);

// --- 3. CENTRAL 3D LOGO EMBLEM (Strictly Upright, Zero Tilt) ---
const centralGroup = new THREE.Group();
scene.add(centralGroup);

// Load your college logo image cleanly ('nsit-project logo.jfif')
const textureLoader = new THREE.TextureLoader();
const logoTexture = textureLoader.load('nsit-logo.jpeg', (texture) => {
    texture.generateMipmaps = true;
    texture.minFilter = THREE.LinearMipmapLinearFilter;
});

// Clean, upright vertical plane facing the camera perfectly
const logoGeometry = new THREE.PlaneGeometry(9, 9);
const logoMaterial = new THREE.MeshStandardMaterial({
    map: logoTexture,
    roughness: 0.1,
    metalness: 0.1,
    transparent: true,
    opacity: 0.65,
    blending: THREE.AdditiveBlending
});
const logoMesh = new THREE.Mesh(logoGeometry, logoMaterial);
centralGroup.add(logoMesh);

// Balanced Outer Cyber Torus Rings (Scaled cleanly around the logo)
const ringGeometry1 = new THREE.TorusGeometry(5.2, 0.04, 16, 100);
const ringMaterial1 = new THREE.MeshStandardMaterial({
    color: 0x00ffcc,
    emissive: 0x00ffcc,
    emissiveIntensity: 0.8,
    wireframe: true
});
const cyberRing1 = new THREE.Mesh(ringGeometry1, ringMaterial1);
centralGroup.add(cyberRing1);

const ringGeometry2 = new THREE.TorusGeometry(5.8, 0.03, 16, 100);
const ringMaterial2 = new THREE.MeshStandardMaterial({
    color: 0xff0055,
    emissive: 0xff0055,
    emissiveIntensity: 0.8,
    wireframe: true
});
const cyberRing2 = new THREE.Mesh(ringGeometry2, ringMaterial2);
centralGroup.add(cyberRing2);

// --- 4. REDESIGNED CYBER ORBITAL RINGS ---
// Thicker, glowing glass-emissive cyber material
const cyberRingMaterial = new THREE.MeshStandardMaterial({
    color: 0x00ffcc, // Cyan Glow
    emissive: 0x00ffcc, 
    emissiveIntensity: 2.5, // Brighter glow
    roughness: 0.2,
    metalness: 0.9,
    transparent: true,
    opacity: 0.9,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide
});

const cyberRingMaterial2 = cyberRingMaterial.clone();
cyberRingMaterial2.color.setHex(0xff00ff); // Magenta Glow
cyberRingMaterial2.emissive.setHex(0xff00ff);

// Ring 1: Clean, thicker inner ring framing the logo tightly
// Parameters: radius, tube, radialSegments, tubularSegments
const ringGeo1 = new THREE.TorusGeometry(6.5, 0.25, 16, 100); 
const cyberRing3 = new THREE.Mesh(ringGeo1, cyberRingMaterial);
centralGroup.add(cyberRing1);

// Ring 2: Slightly larger outer ring rotated perpendicular
const ringGeo2 = new THREE.TorusGeometry(8.0, 0.18, 16, 100);
const cyberRing4 = new THREE.Mesh(ringGeo2, cyberRingMaterial2);
cyberRing2.rotation.x = Math.PI / 2; // Flat horizontal layout
centralGroup.add(cyberRing2);

// Ring 3: Diagonal geometric outer framing ring
const ringGeo3 = new THREE.TorusGeometry(9.5, 0.12, 16, 100);
const cyberRing5 = new THREE.Mesh(ringGeo3, cyberRingMaterial);
cyberRing3.rotation.y = Math.PI / 4; // Diagonal angled layout
centralGroup.add(cyberRing3);

// --- 5. PRO STUDIO LIGHTING ---
const ambientLight = new THREE.AmbientLight(0xffffff, 0.9);
scene.add(ambientLight);

const frontLight = new THREE.DirectionalLight(0xffffff, 1.4);
frontLight.position.set(0, 0, 15);
scene.add(frontLight);

const pointLight1 = new THREE.PointLight(0x00ffcc, 5, 40);
pointLight1.position.set(10, 10, 10);
scene.add(pointLight1);

const pointLight2 = new THREE.PointLight(0xff0055, 4, 40);
pointLight2.position.set(-10, -10, 10);
scene.add(pointLight2);

camera.position.z = 15;


// --- 6. MOUSE PARALLAX TILT (Gentle & Upright) ---
let mouseX = 0;
let mouseY = 0;
let targetX = 0;
let targetY = 0;

document.addEventListener('mousemove', (event) => {
    mouseX = (event.clientX - window.innerWidth / 2) / 400;
    mouseY = (event.clientY - window.innerHeight / 2) / 400;
});

// --- BLUE SQUARE CYBER DECORATIONS ---
const cyberSquaresGroup = new THREE.Group();
scene.add(cyberSquaresGroup);

const squareGeo = new THREE.BoxGeometry(0.35, 0.35, 0.05);
const squareMat = new THREE.MeshStandardMaterial({
    color: 0x00f0ff,
    emissive: 0x00aaff,
    emissiveIntensity: 0.7,
    roughness: 0.2,
    metalness: 0.8,
    transparent: true,
    opacity: 0.0 // Hidden during intro, fades in after "Yes"
});

const squaresCount = 110;
const squareMeshItems = [];

for (let i = 0; i < squaresCount; i++) {
    const square = new THREE.Mesh(squareGeo, squareMat);
    square.position.set(
        (Math.random() - 0.5) * 60,
        (Math.random() - 0.5) * 60,
        (Math.random() - 0.5) * 40 - 15
    );
    square.rotation.x = Math.random() * Math.PI;
    square.rotation.y = Math.random() * Math.PI;
    square.userData = {
        speedY: 0.01 + Math.random() * 0.015,
        rotSpeed: 0.004 + Math.random() * 0.008
    };
    cyberSquaresGroup.add(square);
    squareMeshItems.push(square);
}


// --- 7. ANIMATION LOOP (Zero Z-Axis Roll / Tilt) ---
function animateScene() {
    requestAnimationFrame(animateScene);

    targetX += (mouseX - targetX) * 0.05;
    targetY += (mouseY - targetY) * 0.05;

    // Smooth subtle turning without any side-tilt (Z rotation locked to 0)
    centralGroup.rotation.y = targetX + Math.sin(Date.now() * 0.001) * 0.05;
    centralGroup.rotation.x = -targetY + Math.cos(Date.now() * 0.0008) * 0.04;
    centralGroup.rotation.z = 0; // Strictly upright!

    cyberRing1.rotation.z -= 0.006;
    cyberRing2.rotation.z += 0.005;

    particlesMesh.rotation.y += 0.0006;
    particlesMesh.rotation.x += 0.0002;

    renderer.render(scene, camera);

    // Add this inside animateScene():
squareMeshItems.forEach(sq => {
    sq.rotation.x += sq.userData.rotSpeed;
    sq.rotation.y += sq.userData.rotSpeed;
    sq.position.y += sq.userData.speedY;
    if (sq.position.y > 30) sq.position.y = -30;
});
}
animateScene();

function animate() {
    requestAnimationFrame(animate);

    // --- SMOOTH GYROSCOPIC ROTATIONS ---
    if (typeof cyberRing3 !== 'undefined') {
        cyberRing1.rotation.z += 0.01; // Spin like a flat disc
    }
    if (typeof cyberRing4 !== 'undefined') {
        cyberRing2.rotation.y += 0.008; // Orbit horizontally
    }
    if (typeof cyberRing5 !== 'undefined') {
        cyberRing3.rotation.x += 0.005; // Flip vertically over the scene
        cyberRing3.rotation.y -= 0.005;
    }

    renderer.render(scene, camera);
}
// Responsive Resize
window.addEventListener('resize', () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
});



// --- 2. ASSIGN SAMPLE STUDENT IMAGES TO LETTERS ---
const sampleImages = [
    'https://images.unsplash.com/photo-1523240795612-9a054b0db644?auto=format&fit=crop&w=400&q=80',
    'https://images.unsplash.com/photo-1517486808906-6ca8b3f04846?auto=format&fit=crop&w=400&q=80',
    'https://images.unsplash.com/photo-1543269865-cbf427effbad?auto=format&fit=crop&w=400&q=80',
    'https://images.unsplash.com/photo-1529156069898-49953e39b3ac?auto=format&fit=crop&w=400&q=80'
];

const letterCards = document.querySelectorAll('.letter-card');
letterCards.forEach((card, index) => {
    card.style.setProperty('--bg-img', `url(${sampleImages[index]})`);
});


// --- 3. GSAP CINEMATIC TIMELINE SEQUENCE ---
const tl = gsap.timeline({ defaults: { ease: "power3.out" } });

// Step 1: N - S - I - T Letters Fly-in with staggering
tl.to("#nsit-container", { opacity: 1, duration: 0.1 })
  .from(".letter-card", { 
      y: 100, 
      opacity: 0, 
      scale: 0.5, 
      rotationX: -45, 
      stagger: 0.15, 
      duration: 1 
  })
  .to(".letter-card", { scale: 1.05, duration: 0.8, yoyo: true, repeat: 1 })
  .to("#nsit-container", { opacity: 0, scale: 1.2, duration: 0.6, delay: 0.3 });

// Step 2: "presents" Angle
tl.to("#presents-container", { opacity: 1, duration: 0.1 })
  .from("#presents-container", { scale: 0.2, filter: "blur(10px)", duration: 0.8 })
  .to("#presents-container", { opacity: 0, scale: 1.5, filter: "blur(0px)", duration: 0.6, delay: 0.5 });

// Step 3: ETIMS 2027 Big Screen Reveal
tl.to("#title-container", { opacity: 1, duration: 0.1 })
  .from(".main-title", { y: 50, opacity: 0, duration: 1, ease: "back.out(1.7)" })
  .from(".sub-title", { opacity: 0, letterSpacing: "2px", duration: 1 }, "-=0.5")
  .to(camera.position, { z: 18, duration: 2, ease: "power2.inOut" }, "-=1");

// --- 4. CHAIN "ARE YOU READY?" INTERACTIVE PROMPT AFTER INTRO ---
tl.add(() => {
    // Fade in the Ready overlay right when the title intro finishes
    gsap.to("#ready-overlay", { opacity: 1, pointerEvents: "auto", duration: 0.8 });
});

// --- Evasive "No" Button Logic ---
const noBtn = document.getElementById("no-btn");
function dodgeButton(e) {
    e.preventDefault(); // Prevent accidental clicking/tapping
    // Calculate safe random boundaries relative to screen size
    const rangeX = window.innerWidth > 768 ? 250 : 120;
    const rangeY = window.innerHeight > 768 ? 150 : 80;
    
    const randomX = (Math.random() - 0.5) * rangeX;
    const randomY = (Math.random() - 0.5) * rangeY;
    
    gsap.to(noBtn, {
        x: randomX,
        y: randomY,
        duration: 0.15,
        ease: "power2.out"
    });
}

// Trigger evasion on mouse hover (desktop) and touch start (mobile)
noBtn.addEventListener("mouseover", dodgeButton);
noBtn.addEventListener("touchstart", dodgeButton);

// Whenever user's mouse gets close or tries to hover over "No"
noBtn.addEventListener("mouseover", () => {
    // Generate random coordinates within a bounded container range
    const randomX = (Math.random() - 0.5) * 250;
    const randomY = (Math.random() - 0.5) * 150;
    
    gsap.to(noBtn, {
        x: randomX,
        y: randomY,
        duration: 0.15,
        ease: "power2.out"
    });
});


// --- "YES" TELEPORTATION & ZOOM TRANSITION ---
const yesBtn = document.getElementById("yes-btn");

if (yesBtn) {
    yesBtn.addEventListener("click", () => {
        // 1. Hide intro overlays smoothly
        gsap.to("#ready-overlay", { opacity: 0, scale: 1.2, duration: 0.5, pointerEvents: "none" });
        gsap.to("#title-container", { opacity: 0, duration: 0.4 });

        // 2. Cinematic camera zoom warp through 3D space
        gsap.to(camera.position, {
            z: -5,
            duration: 1.6,
            ease: "power4.in",
            onUpdate: () => {
                if (typeof centralGroup !== 'undefined') {
                    centralGroup.rotation.z += 0.12;
                    centralGroup.scale.multiplyScalar(1.02);
                }
            },
            onComplete: () => {
                // Hide intro wrapper completely
                const introWrapper = document.getElementById('intro-overlay');
                if (introWrapper) introWrapper.style.display = 'none';

                // Shrink and fade out the 3D logo emblem
                if (typeof centralGroup !== 'undefined') {
                    gsap.to(centralGroup.scale, { x: 0, y: 0, z: 0, duration: 0.6 });
                }

                // ERASE THE SPACE THEME: Fade out & remove space particles mesh from scene
                if (typeof particlesMesh !== 'undefined') {
                    gsap.to(particlesMesh.material, { 
                        opacity: 0, 
                        duration: 0.8, 
                        onComplete: () => {
                            scene.remove(particlesMesh);
                        } 
                    });
                }

                // ACTIVATE MAIN SITE (triggers CSS transition)
                const mainContent = document.getElementById('main-content');
                if (mainContent) {
                    mainContent.classList.add('active');
                }

    // SHOW CHATBOT CIRCLE NOW THAT MAIN SITE IS ACTIVE
if (typeof window.setEtimsMainSiteVisible === 'function') {
    window.setEtimsMainSiteVisible(true);
}
            }
        });
    });
}



const menuToggle = document.querySelector('.menu-toggle');
    const navLinks = document.querySelector('.nav-links');

    // Toggle menu view status on press click
    menuToggle.addEventListener('click', () => {
        menuToggle.classList.toggle('open');
        navLinks.classList.toggle('mobile-active');
    });

    // Auto-close menu panels after selecting a navigation target link
    document.querySelectorAll('.nav-links a').forEach(link => {
        link.addEventListener('click', () => {
            menuToggle.classList.remove('open');
            navLinks.classList.remove('mobile-active');
        });
    });