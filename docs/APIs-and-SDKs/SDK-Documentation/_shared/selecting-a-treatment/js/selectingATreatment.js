const treatment = context.treatment("homepage_banner_experiment");
const banner = document.getElementById("homepage-banner");

if (treatment === 1) {
  // Variant B: render the new banner
  banner.textContent = "Check out our latest deals!";
} else {
  // Variant A (control), or any other variant: render the existing banner
  banner.textContent = "Welcome back!";
}
