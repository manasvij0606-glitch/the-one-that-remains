const artwork = document.getElementById("artwork");

function handleResize() {
  // The first sketch can use this hook for its initial size and later resizes.
}

// The observer delivers the initial size as well as subsequent changes.
const resizeObserver = new ResizeObserver(handleResize);
resizeObserver.observe(artwork);
