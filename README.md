<p align="center">
  <img src="https://i.postimg.cc/TKfnzd1j/Gemini-Generated-Image-aocx43aocx43aocx-removebg-preview.png" height="300" width="auto" alt="PhysicsOne Engine Logo" />
</p>

<h1 align="center">PhysicsOne</h1>

<p align="center">
  <b>A Deterministic, High-Performance Real-Time Physics Engine</b>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Status-In%20Development-orange?style=for-the-badge" alt="Status" />
  <img src="https://img.shields.io/badge/Engine-Low--Level%20Architecture-blue?style=for-the-badge" alt="Architecture" />
  <img src="https://img.shields.io/badge/License-MIT-green?style=for-the-badge" alt="License" />
</p>

<br>

---

## Table of Contents

- [Project Overview](#project-overview)
- [Advanced Engine Systems](#advanced-engine-systems)
- [Engine Demonstrations](#engine-demonstrations)
- [Mathematical Foundation & Architecture](#mathematical-foundation--architecture)
- [Contributing](#contributing)
- [License](#license)

---

## Project Overview

Started on **May 15, 2026**, **PhysicsOne** is a real-time computational physics framework engineered from the ground up. Rather than relying on pre-built physics middleware, this engine directly addresses the fundamental mathematical and architectural challenges of physical simulation.

The core system combines computational physics, Separating Axis Theorem (SAT) collision checking, vector mechanics, and numerical integration into a unified, deterministic framework. These principles form the bedrock of production game engines, industrial robotics simulators, CAD platforms, and aerospace engineering systems.

### The Core Engineering Challenge

Physics programming demands balancing absolute mathematical accuracy, tight hardware performance boundaries, and simulation stability simultaneously. Subtle micro-scale errors — such as floating-point drift or unmanaged contact forces — cause severe simulation artifacts: objects tunneling through boundaries, uncontrollable joint jitter, collision energy explosions, or complete state destabilization. PhysicsOne was architected to systematically prevent and resolve these exact failure states.

<br>

---

## Advanced Engine Systems

<table width="100%">
  <tr>
    <td width="50%" valign="top">
      <h3>Geometric Collision Detection</h3>
      <p>Calculates geometric intersections using strict mathematical testing rather than simplified, cheap bounding approximations:</p>
      <ul>
        <li><b>Separating Axis Theorem:</b> Robust convex hull intersection verification.</li>
        <li><b>Manifold Generation:</b> Continuous evaluation of exact penetration depths and surface contact points.</li>
        <li><b>Dynamic Normalization:</b> Real-time computation of precise collision normals.</li>
      </ul>
    </td>
    <td width="50%" valign="top">
      <h3>Rigid Body Dynamics</h3>
      <p>Simulates physical interactions via precise force-accumulation and impulse-resolution models:</p>
      <ul>
        <li><b>Velocity Integration:</b> Semi-implicit Euler methods to ensure stable positional updates across steps.</li>
        <li><b>Rotational Mechanics:</b> Real-time distribution of mass matrices and angular inertia tensors.</li>
        <li><b>Impulse Resolution:</b> Correct, momentum-preserving instantaneous velocity adjustments.</li>
      </ul>
    </td>
  </tr>
</table>

<br>

---

## Engine Demonstrations

### Live Simulation Recordings

<table width="100%">
  <tr>
    <td width="50%" align="center">
      <video src="https://github.com/user-attachments/assets/79a3c5a0-674c-4334-85a3-12720616c2eb" controls width="100%"></video>
    </td>
    <td width="50%" align="center">
      <video src="https://github.com/user-attachments/assets/c327a904-112f-4074-bc61-7351b1228f51" controls width="100%"></video>
    </td>
  </tr>
</table>

### Application Screenshots

<table width="100%">
  <tr>
    <td width="50%" align="center">
      <img src="https://i.postimg.cc/qghyZqhy/Screenshot-2026-05-23-at-12-04-13-PM.png" width="100%" alt="PhysicsOne Screenshot 1" />
    </td>
    <td width="50%" align="center">
      <img src="https://i.postimg.cc/4n7VFy76/Screenshot-2026-05-23-at-12-04-41-PM.png" width="100%" alt="PhysicsOne Screenshot 2" />
    </td>
  </tr>
</table>

<br>

---

## Mathematical Foundation & Architecture

The engine maps data flows across multiple local and global coordinate hierarchies. To guarantee predictability and eliminate structural drift, the system enforces a strict mathematical pipeline.

<br>

---

## Contributing

Contributions are welcome. To get started:

1. Fork the repository and create a feature branch.
2. Keep commits scoped and descriptive.
3. Open a pull request with a clear summary of the change and its motivation.
4. For large changes, open an issue first to discuss the approach.

Please ensure all simulation-related changes include a reproducible test case demonstrating correctness.

<br>

---

## License

This project is licensed under the **MIT License** — see the [LICENSE](LICENSE) file for details.

<br>

<p align="center">
  Built with precision. Engineered for determinism.
</p>
