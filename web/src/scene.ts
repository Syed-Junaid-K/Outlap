// Draws the car, the cones and the ground. It uses the same axes as the
// physics, so x is forward, y is left and z is up.
import {
  BoxGeometry,
  type BufferGeometry,
  CanvasTexture,
  Color,
  ConeGeometry,
  CylinderGeometry,
  DirectionalLight,
  Fog,
  Group,
  HemisphereLight,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  Object3D,
  PerspectiveCamera,
  PlaneGeometry,
  RepeatWrapping,
  RingGeometry,
  Scene,
  SRGBColorSpace,
  WebGLRenderer,
} from "three";
import { CIRCLE_CENTRES, CONES, INNER_RADIUS, LANE_WIDTH } from "./skidpad.ts";
import type { CarSpec } from "./spec.ts";

const TARMAC = 0x5a5f66;
const SKY = 0x9fb0bd;
const CHALK = 0xf3f1ea;
const MARKING = 0xffd02b;
const RUBBER = 0x17191c;

/** Size of one repeat of the ground pattern, m. */
const TILE = 10;

/** Everything needed to draw one frame. Angles in rad, lengths in m. */
export interface Pose {
  x: number;
  y: number;
  heading: number;
  /** Body lean: positive to the right, and nose up. */
  roll: number;
  pitch: number;
  /** Angle of the front wheels, positive left. */
  steer: number;
  /** How far each wheel has turned. */
  spin: number[];
}

export class SkidpadScene {
  readonly #renderer: WebGLRenderer;
  readonly #scene = new Scene();
  readonly #camera = new PerspectiveCamera(55, 1, 0.1, 400);
  readonly #ground: Mesh;
  #car = new Object3D();
  #body = new Object3D();
  #wheels: { steer: Object3D; spin: Object3D }[] = [];
  /** Direction the camera looks. It trails the car, which shows up slides. */
  #view = 0;

  /** Throws if the browser can't do WebGL. */
  constructor(canvas: HTMLCanvasElement) {
    this.#renderer = new WebGLRenderer({ canvas, antialias: true });
    this.#camera.up.set(0, 0, 1);
    this.#scene.background = new Color(SKY);
    // Fades the ground into the sky, so it seems to have no edge.
    this.#scene.fog = new Fog(SKY, 35, 230);
    this.#scene.add(new HemisphereLight(0xffffff, TARMAC, 2.2));
    const sun = new DirectionalLight(0xfff3dc, 2.2);
    sun.position.set(-3, 5, 8);
    this.#scene.add(sun);

    this.#ground = makeGround();
    this.#scene.add(this.#ground, makeMarkings(), makeCones());
  }

  /** Builds the box car to the measurements in the spec. */
  setCar(spec: CarSpec) {
    this.#scene.remove(this.#car);
    this.#car.traverse((part) => {
      if (!(part instanceof Mesh)) return;
      part.geometry.dispose();
      part.material.map?.dispose();
      part.material.dispose();
    });
    ({
      car: this.#car,
      body: this.#body,
      wheels: this.#wheels,
    } = makeCar(spec));
    this.#scene.add(this.#car);
  }

  /** Points the camera straight behind the car at once, after a reset. */
  snapCamera(heading: number) {
    this.#view = heading;
  }

  draw(pose: Pose, seconds: number) {
    this.#car.position.set(pose.x, pose.y, 0);
    this.#car.rotation.z = pose.heading;
    this.#body.rotation.set(pose.roll, -pose.pitch, 0);
    this.#wheels.forEach(({ steer, spin }, index) => {
      steer.rotation.z = index < 2 ? pose.steer : 0;
      spin.rotation.y = pose.spin[index] ?? 0;
    });

    // The ground follows the car a whole tile at a time, so it never runs out
    // and never seems to move.
    this.#ground.position.x = Math.round(pose.x / TILE) * TILE;
    this.#ground.position.y = Math.round(pose.y / TILE) * TILE;

    // Catches up by the same share per second at any frame rate.
    const turn = pose.heading - this.#view;
    this.#view += turn * (1 - Math.exp(-seconds * 5));
    const [cos, sin] = [Math.cos(this.#view), Math.sin(this.#view)];
    this.#camera.position.set(pose.x - 5.2 * cos, pose.y - 5.2 * sin, 2.3);
    this.#camera.lookAt(pose.x + 3 * cos, pose.y + 3 * sin, 0.4);

    this.#resize();
    this.#renderer.render(this.#scene, this.#camera);
  }

  /** Matches the drawing to the size of the canvas on the page. */
  #resize() {
    const { clientWidth, clientHeight } = this.#renderer.domElement;
    // Sharper than this costs a weak graphics chip more than it shows.
    const ratio = Math.min(devicePixelRatio, 1.5);
    const { width, height } = this.#renderer.domElement;
    if (
      width === Math.floor(clientWidth * ratio) &&
      height === Math.floor(clientHeight * ratio)
    ) {
      return;
    }
    this.#renderer.setPixelRatio(ratio);
    this.#renderer.setSize(clientWidth, clientHeight, false);
    this.#camera.aspect = clientWidth / Math.max(clientHeight, 1);
    this.#camera.updateProjectionMatrix();
  }
}

/** A dark spot that fades out towards its edge. */
function softDisc(
  context: CanvasRenderingContext2D,
  x: number,
  y: number,
  radius: number,
  darkness: number,
) {
  const fade = context.createRadialGradient(x, y, 0, x, y, radius);
  fade.addColorStop(0, `rgb(0 0 0 / ${darkness})`);
  fade.addColorStop(0.5, `rgb(0 0 0 / ${darkness * 0.7})`);
  fade.addColorStop(1, "rgb(0 0 0 / 0)");
  context.fillStyle = fade;
  context.fillRect(x - radius, y - radius, 2 * radius, 2 * radius);
}

function makeGround(): Mesh {
  const size = 512;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("no 2D canvas");
  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, size, size);
  // Stones in the tarmac. They are what shows how fast you are going.
  for (let i = 0; i < 9000; i++) {
    const light = Math.random();
    context.fillStyle = light > 0.5 ? "#00000026" : "#ffffff";
    const stone = 1 + Math.random() * 2;
    context.fillRect(Math.random() * size, Math.random() * size, stone, stone);
  }
  // Faint worn patches that can still be made out further away.
  for (let i = 0; i < 10; i++) {
    const radius = 40 + Math.random() * 60;
    const x = radius + Math.random() * (size - 2 * radius);
    const y = radius + Math.random() * (size - 2 * radius);
    softDisc(context, x, y, radius, 0.12);
  }

  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.wrapS = texture.wrapT = RepeatWrapping;
  texture.anisotropy = 8;
  const width = 500;
  texture.repeat.set(width / TILE, width / TILE);
  return new Mesh(
    new PlaneGeometry(width, width),
    new MeshLambertMaterial({ color: TARMAC, map: texture }),
  );
}

/** A chalk line round each inner circle, and the start and finish line. */
function makeMarkings(): Group {
  const chalk = new MeshBasicMaterial({ color: CHALK });
  const markings = new Group();
  for (const { x, y } of CIRCLE_CENTRES) {
    const inner = new Mesh(
      new RingGeometry(INNER_RADIUS - 0.08, INNER_RADIUS, 96),
      chalk,
    );
    inner.position.set(x, y, 0.01);
    markings.add(inner);
  }
  const line = new Mesh(new PlaneGeometry(0.15, LANE_WIDTH), chalk);
  line.position.set(CIRCLE_CENTRES[0].x, 0, 0.01);
  markings.add(line);
  return markings;
}

/** One draw call for each part, however many cones there are. */
function makeCones(): Group {
  const cones = new Group();
  const parts: [BufferGeometry, (colour: string) => number][] = [
    [
      new ConeGeometry(0.1, 0.32, 12)
        .rotateX(Math.PI / 2)
        .translate(0, 0, 0.17),
      (colour) => (colour === "blue" ? 0x1f5fd0 : MARKING),
    ],
    [
      // The stripe: white on blue cones, black on yellow ones.
      new CylinderGeometry(0.048, 0.07, 0.07, 12)
        .rotateX(Math.PI / 2)
        .translate(0, 0, 0.17),
      (colour) => (colour === "blue" ? CHALK : RUBBER),
    ],
    [new BoxGeometry(0.23, 0.23, 0.02).translate(0, 0, 0.01), () => 0x2a2d31],
  ];
  for (const [shape, colourOf] of parts) {
    const mesh = new InstancedMesh(
      shape,
      new MeshLambertMaterial(),
      CONES.length,
    );
    CONES.forEach(({ x, y, colour }, index) => {
      mesh.setMatrixAt(index, new Matrix4().makeTranslation(x, y, 0));
      mesh.setColorAt(index, new Color(colourOf(colour)));
    });
    cones.add(mesh);
  }
  return cones;
}

function makeCar(spec: CarSpec) {
  const { wheelbase, track_front, track_rear, front_weight } = spec.chassis;
  const { radius, width } = spec.tyres;
  const front = wheelbase * (1 - front_weight);
  const rear = front - wheelbase;
  // Settings allow tyres wider than the car, which would turn the body inside out.
  const inside = Math.max(Math.min(track_front, track_rear) - width, 0.3);

  const paint = new MeshLambertMaterial({ color: CHALK });
  const accent = new MeshLambertMaterial({ color: MARKING });
  const dark = new MeshLambertMaterial({ color: RUBBER });
  const box = (
    material: MeshLambertMaterial,
    size: [number, number, number],
    at: [number, number, number],
  ) => {
    const mesh = new Mesh(new BoxGeometry(...size), material);
    mesh.position.set(...at);
    return mesh;
  };

  const body = new Group();
  const tub = inside * 0.62;
  body.add(
    // Main box, from just behind the front wheels to the rear axle.
    box(paint, [wheelbase, tub, 0.36], [(front + rear) / 2 - 0.1, 0, 0.32]),
    // A narrower nose, so it is clear which way the car points.
    box(paint, [0.95, tub * 0.55, 0.24], [front + 0.25, 0, 0.26]),
    box(accent, [0.96, tub * 0.16, 0.245], [front + 0.25, 0, 0.262]),
    // Cockpit and headrest.
    box(dark, [0.6, tub * 0.6, 0.02], [0.05, 0, 0.505]),
    box(accent, [0.16, tub * 0.45, 0.28], [-0.33, 0, 0.62]),
  );

  const car = new Group();
  car.add(body);

  // A soft patch instead of real shadows, which cost a weak laptop too much.
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 64;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("no 2D canvas");
  softDisc(context, 32, 32, 32, 0.85);
  const shadow = new Mesh(
    new PlaneGeometry(wheelbase * 2, track_rear * 1.7),
    new MeshBasicMaterial({
      map: new CanvasTexture(canvas),
      transparent: true,
      depthWrite: false,
    }),
  );
  shadow.position.set((front + rear) / 2 + 0.1, 0, 0.015);
  car.add(shadow);

  const tyreShape = new CylinderGeometry(radius, radius, width, 24);
  const rimShape = new CylinderGeometry(
    radius * 0.6,
    radius * 0.6,
    width * 1.02,
    16,
  );
  const wheels = [
    [front, track_front / 2],
    [front, -track_front / 2],
    [rear, track_rear / 2],
    [rear, -track_rear / 2],
  ].map(([x = 0, y = 0]) => {
    const steer = new Group();
    steer.position.set(x, y, radius);
    const spin = new Group();
    // The bar across the rim is there so you can see the wheel turning.
    spin.add(
      new Mesh(tyreShape, dark),
      new Mesh(rimShape, paint),
      box(dark, [radius * 1.1, width * 1.04, radius * 0.16], [0, 0, 0]),
    );
    steer.add(spin);
    car.add(steer);
    return { steer, spin };
  });
  return { car, body, wheels };
}
