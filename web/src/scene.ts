// Draws the car, the cones and the ground. It uses the same axes as the
// physics, so x is forward, y is left and z is up.
import {
  BoxGeometry,
  BufferGeometry,
  CanvasTexture,
  Color,
  ConeGeometry,
  CylinderGeometry,
  DirectionalLight,
  Euler,
  Float32BufferAttribute,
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
  Scene,
  SRGBColorSpace,
  WebGLRenderer,
} from "three";
import type { CarState } from "./car-state.ts";
import { NOSE } from "./run.ts";
import type { CarSpec } from "./spec.ts";
import type { Cone, Track } from "./track.ts";

const TARMAC = 0x5a5f66;
const SKY = 0x9fb0bd;
const CHALK = 0xf3f1ea;
const MARKING = 0xffd02b;
const RUBBER = 0x17191c;

/** Size of one repeat of the ground pattern, m. */
const TILE = 10;
const MARKING_WIDTH = 0.1;
/** How quickly a cone sliding along the ground slows down, m/s^2. */
const CONE_FRICTION = 7;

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

/** A cone on its way across the ground. */
interface Tumble {
  x: number;
  y: number;
  speed: number;
  /** Direction it is going, rad. */
  course: number;
  /** 0 upright, 1 on its side. */
  fallen: number;
  /** Which way it points, rad. */
  heading: number;
}

export class TrackScene {
  readonly #renderer: WebGLRenderer;
  readonly #scene = new Scene();
  readonly #camera = new PerspectiveCamera(55, 1, 0.1, 400);
  readonly #ground: Mesh;
  #car = new Object3D();
  #body = new Object3D();
  #wheels: { steer: Object3D; spin: Object3D }[] = [];
  #track: Track | undefined;
  #markings = new Object3D();
  #cones: InstancedMesh[] = [];
  /** Cones still moving, by their place in the track's list. */
  readonly #tumbling = new Map<number, Tumble>();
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
    this.#scene.add(this.#ground);
  }

  /** Puts out the cones and paints the lines. */
  setTrack(track: Track) {
    for (const old of [this.#markings, ...this.#cones]) {
      this.#scene.remove(old);
      dispose(old);
    }
    this.#track = track;
    this.#markings = makeMarkings(track);
    this.#cones = makeCones(track.cones);
    this.#scene.add(this.#markings, ...this.#cones);
    this.standCones();
  }

  /** Puts every cone back where it belongs. */
  standCones() {
    this.#tumbling.clear();
    this.#track?.cones.forEach(({ x, y }, index) => {
      this.#placeCone(index, new Matrix4().makeTranslation(x, y, 0));
    });
  }

  /** Sends a cone flying from the car that hit it. */
  knockCone(index: number, car: CarState) {
    const cone = this.#track?.cones[index];
    if (!cone) return;
    const [sin, cos] = [Math.sin(car.heading), Math.cos(car.heading)];
    const away = Math.atan2(cone.y - car.y, cone.x - car.x);
    // Mostly carried along with the car, and partly thrown off to the side.
    const x = car.forward * cos - car.left * sin;
    const y = car.forward * sin + car.left * cos;
    const vx = x + 0.4 * car.speed * Math.cos(away);
    const vy = y + 0.4 * car.speed * Math.sin(away);
    this.#tumbling.set(index, {
      x: cone.x,
      y: cone.y,
      speed: Math.hypot(vx, vy),
      course: Math.atan2(vy, vx),
      fallen: 0,
      heading: Math.atan2(vy, vx),
    });
  }

  #placeCone(index: number, place: Matrix4) {
    for (const mesh of this.#cones) {
      mesh.setMatrixAt(index, place);
      mesh.instanceMatrix.needsUpdate = true;
    }
  }

  #moveCones(seconds: number) {
    for (const [index, cone] of this.#tumbling) {
      cone.x += cone.speed * Math.cos(cone.course) * seconds;
      cone.y += cone.speed * Math.sin(cone.course) * seconds;
      cone.heading += cone.speed * 0.7 * seconds;
      cone.fallen = Math.min(cone.fallen + 6 * seconds, 1);
      cone.speed = Math.max(cone.speed - CONE_FRICTION * seconds, 0);
      const lean = (cone.fallen * Math.PI) / 2;
      this.#placeCone(
        index,
        new Matrix4()
          .makeRotationFromEuler(new Euler(0, lean, cone.heading, "ZYX"))
          // On its side it rests on the edge of its base.
          .setPosition(cone.x, cone.y, 0.115 * cone.fallen),
      );
      if (cone.speed === 0 && cone.fallen === 1) this.#tumbling.delete(index);
    }
  }

  /** Builds the box car to the measurements in the spec. */
  setCar(spec: CarSpec) {
    this.#scene.remove(this.#car);
    dispose(this.#car);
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
    this.#moveCones(Math.min(seconds, 0.1));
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

/** A flat strip along each line painted on the track. */
function makeMarkings(track: Track): Mesh {
  const corners: number[] = [];
  const triangles: number[] = [];
  for (const line of track.markings) {
    line.forEach(({ x, y }, index) => {
      const from = line[index - 1] ?? { x, y };
      const to = line[index + 1] ?? { x, y };
      const [dx, dy] = [to.x - from.x, to.y - from.y];
      const half = MARKING_WIDTH / 2 / Math.hypot(dx, dy);
      const first = corners.length / 3;
      corners.push(x - dy * half, y + dx * half, 0.01);
      corners.push(x + dy * half, y - dx * half, 0.01);
      if (index === 0) return;
      const [a, b, c, d] = [first - 2, first - 1, first, first + 1];
      triangles.push(a, b, c, c, b, d);
    });
  }
  const shape = new BufferGeometry();
  shape.setAttribute("position", new Float32BufferAttribute(corners, 3));
  shape.setIndex(triangles);
  return new Mesh(shape, new MeshBasicMaterial({ color: CHALK }));
}

/** One draw call for each part, however many cones there are. */
function makeCones(cones: Cone[]): InstancedMesh[] {
  const body = { blue: 0x1f5fd0, yellow: MARKING, orange: 0xf0641e };
  const stripe = { blue: CHALK, yellow: RUBBER, orange: CHALK };
  const parts: [BufferGeometry, (cone: Cone) => number][] = [
    [
      new ConeGeometry(0.1, 0.32, 12)
        .rotateX(Math.PI / 2)
        .translate(0, 0, 0.17),
      ({ colour }) => body[colour],
    ],
    [
      new CylinderGeometry(0.048, 0.07, 0.07, 12)
        .rotateX(Math.PI / 2)
        .translate(0, 0, 0.17),
      ({ colour }) => stripe[colour],
    ],
    [new BoxGeometry(0.23, 0.23, 0.02).translate(0, 0, 0.01), () => 0x2a2d31],
  ];
  return parts.map(([shape, colourOf]) => {
    const mesh = new InstancedMesh(
      shape,
      new MeshLambertMaterial(),
      cones.length,
    );
    // Its size is only measured once, and cones can be knocked out of it.
    mesh.frustumCulled = false;
    cones.forEach((cone, index) => {
      mesh.setColorAt(index, new Color(colourOf(cone)));
    });
    return mesh;
  });
}

/** Frees the graphics memory of something that has left the scene. */
function dispose(root: Object3D) {
  root.traverse((part) => {
    if (!(part instanceof Mesh)) return;
    part.geometry.dispose();
    part.material.map?.dispose();
    part.material.dispose();
    if (part instanceof InstancedMesh) part.dispose();
  });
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
    box(paint, [0.95, tub * 0.55, 0.24], [front + NOSE - 0.475, 0, 0.26]),
    box(accent, [0.96, tub * 0.16, 0.245], [front + NOSE - 0.475, 0, 0.262]),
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
