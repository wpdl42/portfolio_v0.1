// Three real orbital planes, shared by line paths and their moving satellites.
// All passes retain the sphere's depth buffer, so rear arcs/points are occluded.
export const orbitalPlanes = [
  // The larger projected paths need lower angular speeds to match the main
  // category satellites' gentle on-screen travel (roughly 1–2px/second).
  {
    radii: [1.65, 1.42],
    tilt: [1.12, 0.15, -0.45],
    speed: 0.008,
    phase: 0.2,
    color: [0.64, 0.6, 0.81],
  },
  {
    radii: [1.5, 1.7],
    tilt: [0.42, 1.08, 0.65],
    speed: -0.0065,
    phase: 1.1,
    color: [0.52, 0.68, 0.82],
  },
  {
    radii: [1.72, 1.5],
    tilt: [0.85, -0.68, 1.35],
    speed: 0.006,
    phase: 2,
    color: [0.78, 0.57, 0.65],
  },
]
export const orbitalSatellites = Array.from({ length: 4 }, (_, index) => ({
  phase: (index * Math.PI) / 2 + index * 0.11,
  radius: index % 2 ? 0.028 : 0.04,
}))
export const orbitalBackdrop = {
  z: -2.6,
  spacing: 0.7,
  extent: 2.8,
  opacity: 0.18,
  color: [0.69, 0.67, 0.75],
} as const
export const orbitalCameraDistance = 5.9
export const orbitalFieldOfView = 36
export const orbitalCategorySlots = [
  { id: "projects", plane: 0, marker: 0 },
  { id: "skills", plane: 0, marker: 2 },
  { id: "journey", plane: 1, marker: 0 },
  { id: "notes", plane: 1, marker: 2 },
  { id: "about", plane: 2, marker: 0 },
  { id: "contact", plane: 2, marker: 2 },
] as const

// Match GLSL's column-major mat2 and perspective exactly. DOM labels and both
// optical passes share each marker's clock, including its individual pause.
export function projectOrbitalSatellite(
  planeIndex: number,
  markerIndex: number,
  time: number,
  view: readonly [number, number],
) {
  const plane = orbitalPlanes[planeIndex],
    marker = orbitalSatellites[markerIndex]
  const angle = marker.phase + plane.phase + time * plane.speed
  let x = Math.cos(angle) * plane.radii[0],
    y = Math.sin(angle) * plane.radii[1],
    z = 0
  function rotate(a: number, b: number, angle: number): [number, number] {
    const c = Math.cos(angle),
      s = Math.sin(angle)
    return [c * a + s * b, -s * a + c * b]
  }
  ;[y, z] = rotate(y, z, plane.tilt[0])
  ;[x, z] = rotate(x, z, plane.tilt[1])
  ;[x, y] = rotate(x, y, plane.tilt[2])
  ;[y, z] = rotate(y, z, view[0])
  ;[x, z] = rotate(x, z, view[1])
  const distance = Math.hypot(x, y, z - orbitalCameraDistance)
  const b = (orbitalCameraDistance * (z - orbitalCameraDistance)) / distance
  const discriminant = b * b - orbitalCameraDistance ** 2 + 1.03 ** 2
  const near = discriminant >= 0 ? -b - Math.sqrt(discriminant) : Infinity
  const scale = orbitalCameraDistance / (orbitalCameraDistance - z)
  const projection = 1 / Math.tan((orbitalFieldOfView * Math.PI) / 360)
  return {
    x: 0.5 + (projection * x) / (orbitalCameraDistance - z) / 2,
    y: 0.5 - (projection * y) / (orbitalCameraDistance - z) / 2,
    depth: z,
    scale,
    occluded: near > 0 && near < distance - marker.radius,
  }
}

// Both the ordinary scene and its glass refraction use the same appearance.
export const orbitalAppearanceSource = `
uniform float uOrbitSoftness;
vec3 orbitalTint(vec3 color) { return mix(color,vec3(1.),uOrbitSoftness); }
float orbitalLineOpacity(float depth) { return mix(.24+.38*depth,.22+.1*depth,uOrbitSoftness); }
vec3 orbitalPearl(vec3 color,vec3 normal) {
  float diffuse=max(dot(normal,normalize(vec3(-.7,.8,1.5))),0.);
  float specular=pow(max(dot(normal,normalize(vec3(-.3,.4,1.))),0.),30.);
  vec3 pearl=mix(orbitalTint(color),vec3(1.),.64)*(.64+.36*diffuse)+vec3(specular*.48);
  return mix(pearl,vec3(1.),uOrbitSoftness*.84);
}`

const vertex = `
precision highp float;
attribute vec3 aPosition;
attribute vec3 aSatellite;
uniform mat4 uProjection;
uniform float uCamera;
uniform vec4 uMarkerTimes;
uniform mediump float uMode;
uniform vec2 uRadii;
uniform vec3 uTilt;
uniform vec2 uView;
uniform float uSpeed;
uniform float uPhase;
uniform float uPixelRatio;
varying mediump vec3 vNormal;
varying mediump float vDepth;
mat2 turn(float angle) { return mat2(cos(angle),-sin(angle),sin(angle),cos(angle)); }
vec3 orbit(vec2 circle) {
  vec3 p=vec3(circle*uRadii,0.);
  p.yz=turn(uTilt.x)*p.yz;
  p.xz=turn(uTilt.y)*p.xz;
  p.xy=turn(uTilt.z)*p.xy;
  p.yz=turn(uView.x)*p.yz;
  p.xz=turn(uView.y)*p.xz;
  return p;
}
void main() {
  float clock=aSatellite.z<.5?uMarkerTimes.x:aSatellite.z<1.5?uMarkerTimes.y:aSatellite.z<2.5?uMarkerTimes.z:uMarkerTimes.w;
  float angle=aSatellite.x+uPhase+clock*uSpeed;
  vec3 center=orbit(vec2(cos(angle),sin(angle)));
  vec3 p=uMode<.5 ? orbit(aPosition.xy) : center+aPosition*aSatellite.y;
  if(uMode>2.5) p=aPosition;
  vNormal=aPosition;
  vDepth=center.z;
  if(uMode<.5||uMode>2.5) vDepth=p.z;
  gl_Position=uProjection*vec4(p-vec3(0.,0.,uCamera),1.);
  gl_PointSize=clamp(24.*uPixelRatio*uCamera/(uCamera-center.z),8.,48.);
}`

const fragment = `
precision mediump float;
${orbitalAppearanceSource}
uniform mediump float uMode;
uniform vec3 uColor;
varying mediump vec3 vNormal;
varying mediump float vDepth;
void main() {
  float depth=smoothstep(-1.7,1.7,vDepth);
  if(uMode>2.5) {
    float fade=1.-smoothstep(1.8,2.8,length(vNormal.xy));
    gl_FragColor=vec4(vec3(${orbitalBackdrop.color.join(",")}),fade*${orbitalBackdrop.opacity}*(1.-uOrbitSoftness));
  } else if(uMode<.5) {
    gl_FragColor=vec4(orbitalTint(uColor),orbitalLineOpacity(depth));
  } else if(uMode<1.5) {
    vec3 n=normalize(vNormal);
    gl_FragColor=vec4(orbitalPearl(uColor,n),1.);
  } else {
    float r=length(gl_PointCoord-.5)*2.;
    if(r>1.) discard;
    float alpha=exp(-r*r*7.)*.22*(.65+.35*depth);
    gl_FragColor=vec4(mix(orbitalTint(uColor),vec3(1.),.5),alpha*mix(1.,.75,uOrbitSoftness));
  }
}`

export function createOrbitalRenderer(gl: WebGLRenderingContext) {
  const shaders: WebGLShader[] = []
  const buffers: WebGLBuffer[] = []
  const program = gl.createProgram()
  function dispose() {
    buffers.forEach((buffer) => gl.deleteBuffer(buffer))
    shaders.forEach((shader) => gl.deleteShader(shader))
    gl.deleteProgram(program)
  }
  try {
    if (!program) throw new Error("Cannot create orbital program")
    for (const [type, source] of [
      [gl.VERTEX_SHADER, vertex],
      [gl.FRAGMENT_SHADER, fragment],
    ] as const) {
      const shader = gl.createShader(type)
      if (!shader) throw new Error("Cannot create orbital shader")
      shaders.push(shader)
      gl.shaderSource(shader, source)
      gl.compileShader(shader)
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS))
        throw new Error(
          gl.getShaderInfoLog(shader) ?? "Orbital shader compilation failed",
        )
      gl.attachShader(program, shader)
    }
    gl.linkProgram(program)
    if (!gl.getProgramParameter(program, gl.LINK_STATUS))
      throw new Error(
        gl.getProgramInfoLog(program) ?? "Orbital shader link failed",
      )
    function buffer(data: Float32Array | Uint16Array) {
      const value = gl.createBuffer()
      if (!value) throw new Error("Cannot create orbital buffer")
      buffers.push(value)
      const target =
        data instanceof Uint16Array ? gl.ELEMENT_ARRAY_BUFFER : gl.ARRAY_BUFFER
      gl.bindBuffer(target, value)
      gl.bufferData(target, data, gl.STATIC_DRAW)
      return value
    }
    // Interleaved position + orbital phase/radius/clock index.
    const paths: number[] = [],
      vertices: number[] = [],
      indices: number[] = [],
      glows: number[] = [],
      backdrop: number[] = []
    for (let line = -4; line <= 4; line++) {
      const at = line * orbitalBackdrop.spacing,
        edge = orbitalBackdrop.extent,
        z = orbitalBackdrop.z
      backdrop.push(
        at,
        -edge,
        z,
        0,
        0,
        0,
        at,
        edge,
        z,
        0,
        0,
        0,
        -edge,
        at,
        z,
        0,
        0,
        0,
        edge,
        at,
        z,
        0,
        0,
        0,
      )
    }
    for (let index = 0; index <= 192; index++) {
      const angle = (index / 192) * Math.PI * 2
      paths.push(Math.cos(angle), Math.sin(angle), 0, 0, 0, 0)
    }
    for (const [clockIndex, { phase, radius }] of orbitalSatellites.entries()) {
      const start = vertices.length / 6
      glows.push(0, 0, 0, phase, radius, clockIndex)
      for (let row = 0; row <= 8; row++)
        for (let column = 0; column <= 12; column++) {
          const theta = (row / 8) * Math.PI,
            phi = (column / 12) * Math.PI * 2
          vertices.push(
            Math.sin(theta) * Math.cos(phi),
            Math.cos(theta),
            Math.sin(theta) * Math.sin(phi),
            phase,
            radius,
            clockIndex,
          )
        }
      for (let row = 0; row < 8; row++)
        for (let column = 0; column < 12; column++) {
          const a = start + row * 13 + column,
            b = a + 13
          indices.push(a, a + 1, b, b, a + 1, b + 1)
        }
    }
    const path = buffer(new Float32Array(paths)),
      markers = buffer(new Float32Array(vertices))
    const indexBuffer = buffer(new Uint16Array(indices)),
      glow = buffer(new Float32Array(glows)),
      background = buffer(new Float32Array(backdrop))
    const position = gl.getAttribLocation(program, "aPosition"),
      satellite = gl.getAttribLocation(program, "aSatellite")
    const uniforms = Object.fromEntries(
      [
        "uProjection",
        "uCamera",
        "uMarkerTimes",
        "uMode",
        "uRadii",
        "uTilt",
        "uView",
        "uSpeed",
        "uPhase",
        "uPixelRatio",
        "uColor",
        "uOrbitSoftness",
      ].map((name) => [name, gl.getUniformLocation(program, name)]),
    )
    function bind(value: WebGLBuffer) {
      gl.bindBuffer(gl.ARRAY_BUFFER, value)
      gl.enableVertexAttribArray(position)
      gl.vertexAttribPointer(position, 3, gl.FLOAT, false, 24, 0)
      gl.enableVertexAttribArray(satellite)
      gl.vertexAttribPointer(satellite, 3, gl.FLOAT, false, 24, 12)
    }
    return {
      draw(
        time: number,
        projection: Float32Array,
        camera: number,
        pixelRatio: number,
        view: readonly [number, number],
        markerTimes?: Float32Array,
        softness = 0,
      ) {
        gl.useProgram(program)
        gl.uniformMatrix4fv(uniforms.uProjection, false, projection)
        gl.uniform1f(uniforms.uCamera, camera)
        gl.uniform1f(uniforms.uOrbitSoftness, softness)
        gl.uniform2f(uniforms.uView, ...view)
        gl.uniform1f(uniforms.uPixelRatio, pixelRatio)
        gl.enable(gl.BLEND)
        gl.depthMask(false)
        gl.blendFuncSeparate(
          gl.SRC_ALPHA,
          gl.ONE_MINUS_SRC_ALPHA,
          gl.ONE,
          gl.ONE_MINUS_SRC_ALPHA,
        )
        bind(background)
        gl.uniform1f(uniforms.uMode, 3)
        gl.drawArrays(gl.LINES, 0, backdrop.length / 6)
        // Opaque markers write depth before translucent paths/glows are drawn.
        for (const mode of [1, 0, 2]) {
          if (mode === 1) {
            gl.disable(gl.BLEND)
            gl.depthMask(true)
            bind(markers)
            gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, indexBuffer)
          } else {
            gl.enable(gl.BLEND)
            gl.depthMask(false)
            gl.blendFuncSeparate(
              gl.SRC_ALPHA,
              gl.ONE_MINUS_SRC_ALPHA,
              gl.ONE,
              gl.ONE_MINUS_SRC_ALPHA,
            )
            bind(mode === 0 ? path : glow)
          }
          gl.uniform1f(uniforms.uMode, mode)
          for (const [planeIndex, plane] of orbitalPlanes.entries()) {
            gl.uniform2f(uniforms.uRadii, plane.radii[0], plane.radii[1])
            gl.uniform3f(
              uniforms.uTilt,
              plane.tilt[0],
              plane.tilt[1],
              plane.tilt[2],
            )
            gl.uniform3f(
              uniforms.uColor,
              plane.color[0],
              plane.color[1],
              plane.color[2],
            )
            gl.uniform1f(uniforms.uSpeed, plane.speed)
            gl.uniform1f(uniforms.uPhase, plane.phase)
            const offset = planeIndex * 4
            gl.uniform4f(
              uniforms.uMarkerTimes,
              markerTimes?.[offset] ?? time,
              markerTimes?.[offset + 1] ?? time,
              markerTimes?.[offset + 2] ?? time,
              markerTimes?.[offset + 3] ?? time,
            )
            if (mode === 1)
              gl.drawElements(
                gl.TRIANGLES,
                indices.length,
                gl.UNSIGNED_SHORT,
                0,
              )
            else
              gl.drawArrays(
                mode === 0 ? gl.LINE_STRIP : gl.POINTS,
                0,
                mode === 0 ? paths.length / 6 : 4,
              )
          }
        }
        gl.depthMask(true)
        gl.disable(gl.BLEND)
        gl.disableVertexAttribArray(position)
        gl.disableVertexAttribArray(satellite)
      },
      dispose,
    }
  } catch (error) {
    dispose()
    throw error
  }
}
