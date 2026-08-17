Drop the three.js files here before running build_viewer.py:

    curl -sL -o three.core.js   https://unpkg.com/three@0.185.1/build/three.core.js
    curl -sL -o three.module.js https://unpkg.com/three@0.185.1/build/three.module.js
    curl -sL -o orbit.js        https://unpkg.com/three@0.185.1/examples/jsm/controls/OrbitControls.js

They are inlined into the output so the finished HTML needs no internet at all.
three.js is MIT licensed.
