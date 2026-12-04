// Covatom Ion (tag) and Covatom Orbit (band capsule + TPU sleeve): enclosures for the BLE tag.
// Build guide: https://covatom.com/perangkat/ion/ (EN: https://covatom.com/en/devices/ion/)
//
// Same electronics in both: a round PCB Ø30 × 1 mm with an nRF52810, the SOS key and two LEDs on the
// front and a CR2032 holder on the back. Open in OpenSCAD, press F6, then File > Export > STL with `part`
// set to each print file in turn: "tag_front", "tag_back", "band_front", "band_back", "sleeve".
// "all" lays every part out side by side to look at.
// PETG for the bodies: face down, 0.16 mm layers, 4 walls, 40% infill, no supports.
// TPU 95A for the sleeve: flat, 0.2 mm layers, 3 walls, 20% infill, 20 mm/s.
//
// The coin cell is behind screws on purpose (button batteries are deadly if swallowed): the tag
// closes with two M1.6 × 5 self-tapping screws and a hook at the bottom, the band capsule with three.

part = "all";

pcb_d = 30;  cav_r = 16.2;     // PCB and the round cavity around it
T = 10.5;                      // tag thickness; the band capsule is 11
wall_f = 1.4;                  // face thickness
lip = 0.8;  lip_h = 1.2;       // the back half's lip that locates the front half
key_d = 7.2;  led_d = 1.8;     // key opening (Ø6.6 cap) and light pipe hole
screw_d = 1.3;  boss_d = 3.6;  // M1.6 self-tapping straight into PETG
$fn = 64;

// Tag: 36 × 46 pebble, PCB centred 4 mm below the middle, lanyard slot in the solid top.
tag = [36, 46];  tag_r = 15;  pcb_y = -4;
slot = [12, 4];  slot_y = 16.5;
tag_screws = [[-11, 13], [11, 13]];

// Band: Ø40 capsule, PCB centred, three screws in the wall.
band_d = 40;  band_T = 11;
band_screws = [for (a = [90, 210, 330]) [18.2 * cos(a), 18.2 * sin(a)]];

module rrect(w, h, r) { offset(r) square([w - 2 * r, h - 2 * r], center = true); }
module outline(kind) { if (kind == "tag") rrect(tag[0], tag[1], tag_r); else circle(d = band_d); }
function cy(kind) = kind == "tag" ? pcb_y : 0;
function screws(kind) = kind == "tag" ? tag_screws : band_screws;
function thick(kind) = kind == "tag" ? T : band_T;

// One half, face down on the bed (z = 0 is the outer face).
module half(kind, front) {
    h = thick(kind) / 2;
    difference() {
        union() {
            linear_extrude(h) outline(kind);
            // the back half carries a lip that the front half sits over
            if (!front) translate([0, cy(kind), h - 0.01]) linear_extrude(lip_h)
                difference() { circle(r = cav_r + lip); circle(r = cav_r); }
        }
        // cavity, minus the bosses
        translate([0, 0, wall_f]) linear_extrude(h) difference() {
            translate([0, cy(kind)]) circle(r = cav_r + (front ? lip + 0.15 : 0));
            for (s = screws(kind)) translate(s) circle(d = boss_d);
        }
        for (s = screws(kind)) translate([s[0], s[1], -0.1])
            if (front) cylinder(d = screw_d, h = h + 1);                       // screw bites here
            else { cylinder(d = 1.8, h = h + 1); cylinder(d1 = 3.4, d2 = 1.8, h = 0.9); } // countersunk head
        if (kind == "tag") translate([0, slot_y, -0.1]) linear_extrude(h + lip_h + 1) rrect(slot[0], slot[1], 1.9);
        if (front) {
            translate([0, cy(kind), -0.1]) cylinder(d = key_d, h = wall_f + 1);
            translate([0, cy(kind) + 9, -0.1]) cylinder(d = led_d, h = wall_f + 1);
            // the name, debossed 0.4 mm (mirrored: this face is printed down)
            translate([0, cy(kind) - 10.5, -0.01]) linear_extrude(0.4) mirror([1, 0])
                text(kind == "tag" ? "COVATOM ION" : "ORBIT", size = 2.6, halign = "center", valign = "center", font = "Liberation Sans:style=Bold");
        } else {
            // a vent so the cell holder clears, and the hook slot at the tag's bottom
            if (kind == "tag") translate([0, -tag[1] / 2 + 2.4, h - 1]) cube([6, 1.4, 4], center = true);
        }
    }
    if (front && kind == "tag") translate([0, -tag[1] / 2 + 2.4, h - 0.01]) // the hook
        translate([-2.8, -0.6, 0]) cube([5.6, 1.2, lip_h + 0.6]);
}

// The key cap, printed separately in red PETG: a Ø6.6 button with a collar that keeps it inside.
module key() { cylinder(d = 6.6, h = 2.4); cylinder(d = 8.6, h = 0.6); }

// TPU sleeve: holds the band capsule and threads onto a 20 mm silicone strap through two slots.
module sleeve() {
    difference() {
        union() {
            cylinder(d = band_d + 5.6, h = band_T - 2);
            for (s = [-1, 1]) translate([0, s * (band_d / 2 + 2), (band_T - 2) / 2]) cube([24, 8, band_T - 2], center = true);
        }
        translate([0, 0, 1.2]) cylinder(d = band_d + 0.3, h = band_T);   // the capsule, snug
        translate([0, 0, -0.1]) cylinder(d = 30, h = 2);                // window for the face
        for (s = [-1, 1]) translate([0, s * (band_d / 2 + 2.4), (band_T - 2) / 2]) cube([21, 3, band_T], center = true); // strap slots
    }
}

if (part == "tag_front") half("tag", true);
if (part == "tag_back") half("tag", false);
if (part == "band_front") half("band", true);
if (part == "band_back") half("band", false);
if (part == "sleeve") sleeve();
if (part == "key") key();
if (part == "all") {
    half("tag", true); translate([42, 0]) half("tag", false);
    translate([0, -52]) half("band", true); translate([46, -52]) half("band", false);
    translate([100, -52]) sleeve(); translate([90, 0]) key();
}
