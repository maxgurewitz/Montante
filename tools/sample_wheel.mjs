import { Vector2, Vector3 } from "three";
import { greatsword } from "../src/greatsword.ts";
import { palmAt } from "../src/swordsmanPose.ts";

// Fixed inputs and camera from the original study. Each revision gets the
// same rehearsal. The fixed input camera supplies the aim axes.
const azimuth = 72.75;
const inputs = [[48,-.68],[132,-.76],[256,.37],[501,.60],[610,-.70],[741,-.52],[870,.25],[1028,-.64],[1120,.32]];
const groups = {
  "Posture": ["head","neck","chest","left_shoulder","right_shoulder","left_hip","right_hip"],
  "Feet and knees": ["left_foot","right_foot","left_knee","right_knee"],
  "Arms and hands": ["left_elbow","right_elbow","left_hand","right_hand"],
  "Carried object": ["pommel","grip","guard_left","guard_right","tip"],
};
const links = [["head","neck"],["neck","chest"],["left_shoulder","right_shoulder"],["left_hip","right_hip"],
  ...["left","right"].flatMap(s => [["shoulder","elbow"],["elbow","hand"],["shoulder","hip"],["hip","knee"],["knee","foot"]]
    .map(([a,b]) => [s+"_"+a,s+"_"+b])), ["pommel","tip"],["guard_left","guard_right"]];

export function sampleWheel(hero, origin, inputCamera, tick, strike, phase) {
  const frames = [], commands = new Map(inputs);
  const angle = azimuth * Math.PI / 180;
  const eye = new Vector3(Math.sin(angle)*5.5, 1.58, -Math.cos(angle)*5.5);
  const look = new Vector3(0,1.10,0).sub(eye).normalize();
  const right = look.clone().cross(new Vector3(0,1,0)).normalize();
  const up = right.clone().cross(look);
  const point = (node,x=0,y=0,z=0) => node.localToWorld(new Vector3(x,y,z)).sub(origin);
  let anchor, height;
  for (let step=0; step<1368; step++) {
    if (commands.has(step)) {
      const yaw = Math.PI * commands.get(step);
      const player = hero.root.getWorldPosition(new Vector3());
      const target = player.clone().add(new Vector3(-Math.sin(yaw),0,-Math.cos(yaw))).project(inputCamera);
      const center = player.project(inputCamera);
      const direction = new Vector2((target.x-center.x)*inputCamera.aspect,center.y-target.y).normalize();
      strike(direction.x,direction.y);
    }
    if (step % 4 === 0) {
      const pose = { head: point(hero.head,0,.13,-.015) };
      for (const [i,side] of ["left","right"].entries()) {
        pose[side+"_shoulder"] = point(hero.arms[i]);
        pose[side+"_elbow"] = point(hero.forearms[i]);
        pose[side+"_hand"] = palmAt(hero,i,new Vector3()).sub(origin);
        pose[side+"_hip"] = point(hero.thighs[i]);
        pose[side+"_knee"] = point(hero.shins[i]);
        pose[side+"_foot"] = point(hero.feet[i],0,-.045,-.06);
      }
      const shoulders = pose.left_shoulder.clone().lerp(pose.right_shoulder,.5);
      const hips = pose.left_hip.clone().lerp(pose.right_hip,.5);
      pose.chest = shoulders.clone().lerp(hips,.30);
      pose.neck = shoulders.clone().lerp(pose.head,.36);
      const prop = hero.weapon;
      pose.pommel = point(prop,0,greatsword.pommel);
      pose.grip = point(prop,0,.01);
      pose.guard_left = point(prop,-.34,.265);
      pose.guard_right = point(prop,.34,.265);
      pose.tip = point(hero.bladeTip);
      const points = {}, world = {};
      for (const [key,p] of Object.entries(pose)) {
        world[key] = p.toArray();
        const ray = p.clone().sub(eye);
        points[key] = [ray.dot(right)/ray.dot(look),ray.dot(up)/ray.dot(look)];
      }
      if (!anchor) {
        anchor = [...points.right_foot];
        height = points.head[1]-anchor[1];
      }
      for (const p of Object.values(points)) {
        p[0] = (p[0]-anchor[0])/height;
        p[1] = (p[1]-anchor[1])/height;
      }
      frames.push({ frame: step/4, time: step/120, phase: phase(), points, world });
    }
    tick();
  }
  return { label: "Montante QA replay", fps: 30, space: "opening-height-y-up",
    calibration: { origin: "opening right shoe", height: "opening head to right shoe",
      eye: eye.toArray(), target: [0,1.10,0], azimuthDegrees: azimuth },
    simulationHz: 120, inputs: inputs.map(([tick, heading]) => ({tick, yawRadians: heading * Math.PI})),
    groups, links, frames };
}
