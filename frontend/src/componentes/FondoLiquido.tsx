'use client';

import { useEffect, useRef } from 'react';

const vertexShaderSource = `
  attribute vec2 a_position;
  void main() {
    gl_Position = vec4(a_position, 0.0, 1.0);
  }
`;

const fragmentShaderSource = `
  precision mediump float;

  uniform vec2 u_resolution;
  uniform float u_time;
  uniform vec3 u_deep;
  uniform vec3 u_navy;
  uniform vec3 u_blue;
  uniform vec3 u_blueLight;
  uniform vec3 u_gold;

  void main() {
    vec2 uv = gl_FragCoord.xy / u_resolution;
    vec2 p = (uv - 0.5) * vec2(u_resolution.x / u_resolution.y, 1.0);
    float t = u_time;

    vec2 warp = vec2(
      sin(p.y * 2.7 + t * 0.18) + cos(p.x * 1.9 - t * 0.12),
      cos(p.x * 2.2 - t * 0.14) + sin(p.y * 1.6 + t * 0.1)
    ) * 0.16;
    vec2 q = p + warp;

    float waveA = sin(q.x * 2.1 + cos(q.y * 2.4 + t * 0.18) * 0.8);
    float waveB = cos(q.y * 1.7 + sin(q.x * 2.1 - t * 0.16) * 0.65);
    float field = (waveA + waveB) * 0.5;
    float blueBlend = smoothstep(-0.5, 0.65, field);
    vec3 color = mix(u_deep, u_navy, blueBlend);

    float blueFlow = sin(q.x * 1.2 - q.y * 0.7 + sin(q.y * 1.2 + t * 0.14) * 0.65);
    color = mix(color, u_blue, smoothstep(-0.15, 0.85, blueFlow) * 0.68);

    float lightFlow = cos(q.x * 1.35 + q.y * 0.8 + sin(q.y * 1.8 - t * 0.12) * 0.5);
    color = mix(color, u_blueLight, smoothstep(0.28, 0.95, lightFlow) * 0.42);

    float goldFlow = sin(q.x * 0.9 + q.y * 1.4 + sin(q.x * 0.8 - t * 0.1) * 0.5);
    color = mix(color, u_gold, smoothstep(0.72, 0.98, goldFlow) * 0.2);

    float vignette = 1.0 - smoothstep(0.35, 1.6, length(p)) * 0.2;
    gl_FragColor = vec4(color * vignette, 1.0);
  }
`;

type ColorUniform = [number, number, number];

function compilarShader(
  gl: WebGLRenderingContext,
  tipo: number,
  source: string,
): WebGLShader | null {
  const shader = gl.createShader(tipo);
  if (!shader) {
    console.error('No se pudo crear un shader para el fondo del inicio de sesión.');
    return null;
  }

  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    console.error('No se pudo compilar el fondo WebGL:', gl.getShaderInfoLog(shader));
    gl.deleteShader(shader);
    return null;
  }

  return shader;
}

function colorDePaleta(nombre: string): ColorUniform {
  const valor = getComputedStyle(document.documentElement)
    .getPropertyValue(nombre)
    .trim()
    .replace('#', '');
  if (!/^[\da-f]{6}$/i.test(valor)) {
    console.error(`El color ${nombre} de la paleta debe estar en formato hexadecimal de seis dígitos.`);
    return [0, 0, 0];
  }

  return [
    Number.parseInt(valor.slice(0, 2), 16) / 255,
    Number.parseInt(valor.slice(2, 4), 16) / 255,
    Number.parseInt(valor.slice(4, 6), 16) / 255,
  ];
}

export default function FondoLiquido() {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const gl = canvas.getContext('webgl', {
      alpha: false,
      antialias: false,
      powerPreference: 'low-power',
    });
    if (!gl) {
      console.warn('WebGL no está disponible; se mostrará el fondo institucional estático.');
      return;
    }

    const vertexShader = compilarShader(gl, gl.VERTEX_SHADER, vertexShaderSource);
    const fragmentShader = compilarShader(gl, gl.FRAGMENT_SHADER, fragmentShaderSource);
    if (!vertexShader || !fragmentShader) {
      if (vertexShader) gl.deleteShader(vertexShader);
      if (fragmentShader) gl.deleteShader(fragmentShader);
      return;
    }

    const program = gl.createProgram();
    if (!program) {
      console.error('No se pudo crear el programa WebGL para el fondo.');
      gl.deleteShader(vertexShader);
      gl.deleteShader(fragmentShader);
      return;
    }

    gl.attachShader(program, vertexShader);
    gl.attachShader(program, fragmentShader);
    gl.linkProgram(program);
    gl.deleteShader(vertexShader);
    gl.deleteShader(fragmentShader);

    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      console.error('No se pudo enlazar el fondo WebGL:', gl.getProgramInfoLog(program));
      gl.deleteProgram(program);
      return;
    }

    const buffer = gl.createBuffer();
    const positionLocation = gl.getAttribLocation(program, 'a_position');
    const resolutionLocation = gl.getUniformLocation(program, 'u_resolution');
    const timeLocation = gl.getUniformLocation(program, 'u_time');
    const paletteLocations = [
      gl.getUniformLocation(program, 'u_deep'),
      gl.getUniformLocation(program, 'u_navy'),
      gl.getUniformLocation(program, 'u_blue'),
      gl.getUniformLocation(program, 'u_blueLight'),
      gl.getUniformLocation(program, 'u_gold'),
    ];

    if (
      !buffer ||
      positionLocation < 0 ||
      !resolutionLocation ||
      !timeLocation ||
      paletteLocations.some((location) => !location)
    ) {
      console.error('No se pudieron preparar los recursos del fondo WebGL.');
      if (buffer) gl.deleteBuffer(buffer);
      gl.deleteProgram(program);
      return;
    }

    gl.useProgram(program);
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]),
      gl.STATIC_DRAW,
    );
    gl.enableVertexAttribArray(positionLocation);
    gl.vertexAttribPointer(positionLocation, 2, gl.FLOAT, false, 0, 0);

    const palette = [
      colorDePaleta('--brand-deep'),
      colorDePaleta('--brand-navy'),
      colorDePaleta('--brand-blue'),
      colorDePaleta('--brand-blue-light'),
      colorDePaleta('--brand-gold'),
    ];
    palette.forEach((color, index) => {
      gl.uniform3fv(paletteLocations[index], color);
    });

    const movimientoReducido = window.matchMedia('(prefers-reduced-motion: reduce)');
    let frameId: number | null = null;
    let inicio = performance.now();

    const dibujar = (tiempo: number) => {
      gl.uniform1f(timeLocation, tiempo);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    };

    const animar = (ahora: number) => {
      dibujar((ahora - inicio) / 1000);
      if (!movimientoReducido.matches) {
        frameId = window.requestAnimationFrame(animar);
      }
    };

    const redimensionar = () => {
      const escala = Math.min(window.devicePixelRatio || 1, 1.5);
      const ancho = Math.max(1, Math.floor(window.innerWidth * escala));
      const alto = Math.max(1, Math.floor(window.innerHeight * escala));
      if (canvas.width !== ancho || canvas.height !== alto) {
        canvas.width = ancho;
        canvas.height = alto;
      }
      gl.viewport(0, 0, ancho, alto);
      gl.uniform2f(resolutionLocation, ancho, alto);
      if (movimientoReducido.matches) dibujar(0);
    };

    const iniciarAnimacion = () => {
      inicio = performance.now();
      frameId = window.requestAnimationFrame(animar);
    };

    const actualizarMovimiento = () => {
      if (frameId !== null) {
        window.cancelAnimationFrame(frameId);
        frameId = null;
      }
      if (movimientoReducido.matches) {
        dibujar(0);
      } else {
        iniciarAnimacion();
      }
    };

    redimensionar();
    if (movimientoReducido.matches) dibujar(0);
    else iniciarAnimacion();

    window.addEventListener('resize', redimensionar);
    movimientoReducido.addEventListener('change', actualizarMovimiento);

    return () => {
      window.removeEventListener('resize', redimensionar);
      movimientoReducido.removeEventListener('change', actualizarMovimiento);
      if (frameId !== null) window.cancelAnimationFrame(frameId);
      gl.deleteBuffer(buffer);
      gl.deleteProgram(program);
    };
  }, []);

  return <canvas ref={canvasRef} className="fondo-liquido" aria-hidden="true" />;
}
