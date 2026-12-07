import {
  orbitalAppearanceSource,
  orbitalBackdrop,
  orbitalPlanes,
  orbitalSatellites,
} from "@/lib/orb-orbits"

const scalar = (value: number) => value.toFixed(8)
const vector = (values: number[]) =>
  `vec${values.length}(${values.map(scalar).join(",")})`

// Trace the same scene that the ordinary orbital pass draws, not a screenshot
// or the old matcap. Rear geometry is reached by the ray leaving solid glass.
const tracePlanes = orbitalPlanes
  .map(
    (plane, planeIndex) => `
  {
    vec2 radii=${vector(plane.radii)};
    vec3 tilt=${vector(plane.tilt)}, tint=${vector(plane.color)};
    vec3 localOrigin=toPlane(origin,tilt), localRay=toPlane(direction,tilt);
    if(abs(localRay.z)>.0001) {
      float t=-localOrigin.z/localRay.z;
      if(t>.001&&t<nearest) {
        vec2 hit=(localOrigin+localRay*t).xy;
        float distance=abs(length(hit/radii)-1.)*min(radii.x,radii.y);
        float edge=1.-smoothstep(.003,.010,distance);
        if(edge>.001) {
          vec3 world=origin+direction*t;
          float opacity=orbitalLineOpacity(smoothstep(-1.7,1.7,world.z));
          color=mix(background,orbitalTint(tint),edge*opacity);nearest=t;
        }
      }
    }
    ${orbitalSatellites
      .map(
        (marker, markerIndex) => `{
      float angle=${scalar(marker.phase + plane.phase)}+uOrbitalTimes${planeIndex}.${"xyzw"[markerIndex]}*${scalar(plane.speed)};
      vec3 center=orbitPoint(vec2(cos(angle),sin(angle)),radii,tilt);
      float t=sphereHit(origin-center,direction,${scalar(marker.radius)});
      if(t>.001&&t<nearest) {
        vec3 normal=normalize(origin+direction*t-center);
        color=orbitalPearl(tint,normal);nearest=t;
      }
    }`,
      )
      .join("\n")}
  }`,
  )
  .join("\n")

export const glassFragmentSource = `
precision highp float;
${orbitalAppearanceSource}
uniform mediump float uCameraDistance;
uniform mediump float uTime;
uniform vec2 uOrbitView;
uniform vec4 uOrbitalTimes0;
uniform vec4 uOrbitalTimes1;
uniform vec4 uOrbitalTimes2;
uniform float uGlassIor;
uniform float uGlassReflection;
uniform float uGlassAbsorption;
varying mediump vec3 vPosition;

mat2 turn(float angle) { return mat2(cos(angle),-sin(angle),sin(angle),cos(angle)); }
vec3 orbitPoint(vec2 circle,vec2 radii,vec3 tilt) {
  vec3 p=vec3(circle*radii,0.);
  p.yz=turn(tilt.x)*p.yz;p.xz=turn(tilt.y)*p.xz;p.xy=turn(tilt.z)*p.xy;
  p.yz=turn(uOrbitView.x)*p.yz;p.xz=turn(uOrbitView.y)*p.xz;
  return p;
}
vec3 toPlane(vec3 p,vec3 tilt) {
  p.xz=turn(-uOrbitView.y)*p.xz;p.yz=turn(-uOrbitView.x)*p.yz;
  p.xy=turn(-tilt.z)*p.xy;p.xz=turn(-tilt.y)*p.xz;p.yz=turn(-tilt.x)*p.yz;
  return p;
}
float sphereHit(vec3 origin,vec3 direction,float radius) {
  float b=dot(origin,direction),d=b*b-dot(origin,origin)+radius*radius;
  if(d<0.)return -1.;
  float near=-b-sqrt(d),far=-b+sqrt(d);
  return near>.0001?near:far;
}
vec3 backdrop(vec3 origin,vec3 direction) {
  float t=(-2.6-origin.z)/(abs(direction.z)>.0001?direction.z:-.0001);
  vec2 p=(origin+direction*max(t,0.)).xy;
  vec3 color=vec3(.97255,.96471,.95294);
  float cool=exp(-dot(p-vec2(-.7,.6),p-vec2(-.7,.6))*.42);
  float warm=exp(-dot(p-vec2(1.1,-.5),p-vec2(1.1,-.5))*.55);
  color=mix(color,vec3(.89,.91,.96),cool*.16);
  color=mix(color,vec3(.98,.91,.89),warm*.12);
  vec2 grid=abs(mod(p+${scalar(orbitalBackdrop.spacing / 2)},${scalar(orbitalBackdrop.spacing)})-${scalar(orbitalBackdrop.spacing / 2)});
  float line=1.-smoothstep(.002,.009,min(grid.x,grid.y));
  float fade=1.-smoothstep(1.8,${scalar(orbitalBackdrop.extent)},length(p));
  return mix(color,${vector([...orbitalBackdrop.color])},line*fade*${scalar(orbitalBackdrop.opacity)}*(1.-uOrbitSoftness));
}
vec3 scene(vec3 origin,vec3 direction) {
  vec3 background=backdrop(origin,direction),color=background;
  float nearest=10000.;
  ${tracePlanes}
  return color;
}
vec3 studio(vec3 direction) {
  // Broad studio cards reflected by a smooth dielectric surface.
  vec3 base=mix(vec3(.65,.69,.76),vec3(.94,.95,.98),smoothstep(-.6,.8,direction.y));
  float left=pow(max(dot(direction,normalize(vec3(-.7,.8,.8))),0.),80.);
  float right=pow(max(dot(direction,normalize(vec3(.9,.1,.65))),0.),100.);
  float top=pow(max(dot(direction,normalize(vec3(.1,1.,.4))),0.),100.);
  // Keep studio cards HDR until the final composite so smooth glass has
  // crisp reflected highlights rather than a diffuse, milky surface.
  return base+vec3(1.)*(left*6.+right*4.5+top*3.);
}
void main() {
  vec3 camera=vec3(0.,0.,uCameraDistance),incoming=normalize(vPosition-camera);
  float entryDistance=sphereHit(camera,incoming,1.);
  if(entryDistance<0.)discard;
  vec3 entry=camera+incoming*entryDistance,normal=normalize(entry);
  float ior=max(1.,uGlassIor);
  vec3 inside=refract(incoming,normal,1./ior);
  vec3 insideOrigin=entry-normal*.0005;
  float b=dot(insideOrigin,inside);
  float exitDistance=-b+sqrt(max(0.,b*b-dot(insideOrigin,insideOrigin)+1.));
  vec3 exitPoint=insideOrigin+inside*exitDistance,exitNormal=normalize(exitPoint);
  vec3 outgoing=refract(inside,-exitNormal,ior);
  // Never normalize a zero vector at a grazing total-internal-reflection edge.
  bool internalReflection=dot(outgoing,outgoing)<.00001;
  vec3 transmission=internalReflection?studio(reflect(inside,-exitNormal)):scene(exitPoint+outgoing*.001,normalize(outgoing));
  transmission*=exp(-vec3(1.1,.6,.25)*uGlassAbsorption*exitDistance);
  float base=pow((ior-1.)/(ior+1.),2.);
  float fresnel=base+(1.-base)*pow(1.-max(dot(-incoming,normal),0.),5.);
  float reflected=internalReflection?1.:clamp(fresnel*(2.-fresnel)*uGlassReflection,0.,1.);
  vec3 color=mix(transmission,studio(reflect(incoming,normal)),reflected);
  // Opaque optical composite: alpha transparency is not used to fake glass.
  gl_FragColor=vec4(clamp(color,0.,1.),1.);
}`
