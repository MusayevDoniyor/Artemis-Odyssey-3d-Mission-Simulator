# Raw Asset Sources & Original Downloads

This directory holds raw unoptimized downloads, high-resolution source maps, original audio recordings, and CAD/3D source files during autonomous runs.
Individual raw downloads in this directory are untracked by git (via `.gitignore`) to protect repository size.
All production assets are optimized (`gltf-transform`, WebP compression, audio normalization) and committed to `public/` or `src/`.

## Manifest of Raw Sources
| Date | Asset Name | Source URL | Original Format / Size | Licence |
|---|---|---|---|---|
| 2026-11-16 | Asteroid 101955 Bennu | https://raw.githubusercontent.com/nasa/NASA-3D-Resources/master/3D%20Models/1999%20RQ36%20asteroid/1999%20RQ36%20asteroid.glb | GLB / 329 KB | Public Domain (NASA) |
| 2026-11-16 | Sun 2K Texture | https://www.solarsystemscope.com/textures/download/2k_sun.jpg | JPG / 822 KB | CC-BY 4.0 (Solar System Scope) |
| 2026-11-16 | Mercury 2K Texture | https://www.solarsystemscope.com/textures/download/2k_mercury.jpg | JPG / 872 KB | CC-BY 4.0 (Solar System Scope) |
| 2026-11-16 | Venus Cloud 2K Texture | https://www.solarsystemscope.com/textures/download/2k_venus_atmosphere.jpg | JPG / 229 KB | CC-BY 4.0 (Solar System Scope) |
| 2026-11-16 | Venus Surface 2K Texture | https://www.solarsystemscope.com/textures/download/2k_venus_surface.jpg | JPG / 885 KB | CC-BY 4.0 (Solar System Scope) |
| 2026-11-16 | Earth Night 2K Texture | https://www.solarsystemscope.com/textures/download/2k_earth_nightmap.jpg | JPG / 255 KB | CC-BY 4.0 (Solar System Scope) |
| 2026-11-16 | Jupiter 2K Texture | https://www.solarsystemscope.com/textures/download/2k_jupiter.jpg | JPG / 498 KB | CC-BY 4.0 (Solar System Scope) |
| 2026-11-16 | Saturn 2K Texture | https://www.solarsystemscope.com/textures/download/2k_saturn.jpg | JPG / 199 KB | CC-BY 4.0 (Solar System Scope) |
| 2026-11-16 | Saturn Ring Texture | https://www.solarsystemscope.com/textures/download/2k_saturn_ring_alpha.png | PNG / 12 KB | CC-BY 4.0 (Solar System Scope) |
| 2026-11-16 | Uranus 2K Texture | https://www.solarsystemscope.com/textures/download/2k_uranus.jpg | JPG / 77 KB | CC-BY 4.0 (Solar System Scope) |
| 2026-11-16 | Neptune 2K Texture | https://www.solarsystemscope.com/textures/download/2k_neptune.jpg | JPG / 241 KB | CC-BY 4.0 (Solar System Scope) |
| 2026-11-16 | Ceres 2K Texture | https://www.solarsystemscope.com/textures/download/2k_ceres_fictional.jpg | JPG / 1.12 MB | CC-BY 4.0 (Solar System Scope) |
| 2026-11-16 | Saturn V Launch Vehicle | https://raw.githubusercontent.com/nasa/NASA-3D-Resources/master/3D%20Models/Saturn%20V/Saturn%20V.glb | GLB / 927 KB | Public Domain (NASA) |
| 2026-11-16 | STS-82 Launch Audio Roar | https://archive.org/download/NasaLaunchAudio/sts-82_launch.ogg | OGG / 947 KB | Public Domain (NASA / Internet Archive) |
| 2026-11-16 | STS-61 Distant Launch Audio | https://archive.org/download/NasaLaunchAudio/sts-61_launch.ogg | OGG / 1.08 MB | Public Domain (NASA / Internet Archive) |
| 2026-11-16 | Apollo Lunar Module | https://raw.githubusercontent.com/nasa/NASA-3D-Resources/master/3D%20Models/Apollo%2011%20Lunar%20Module/Apollo%2011%20Lunar%20Module.glb | GLB / 716 KB | Public Domain (NASA) |
| 2026-11-16 | International Space Station | https://raw.githubusercontent.com/nasa/NASA-3D-Resources/master/3D%20Models/International%20Space%20Station%20(ISS)/International%20Space%20Station%20(ISS).glb | GLB / 476 KB | Public Domain (NASA). `tools/station/bake.mjs` makes `public/assets/artemis2/station.glb` from it |
| 2026-11-16 | James Webb Space Telescope | https://raw.githubusercontent.com/nasa/NASA-3D-Resources/master/3D%20Models/James%20Webb%20Space%20Telescope/James%20Webb%20Space%20Telescope.glb | GLB / 1.00 MB | Public Domain (NASA) |
| 2026-11-16 | TDRS Communication Satellite | https://raw.githubusercontent.com/nasa/NASA-3D-Resources/master/3D%20Models/Tracking%20and%20Data%20Relay%20Satellite%20(TDRS)/Tracking%20and%20Data%20Relay%20Satellite%20(TDRS).glb | GLB / 96.8 KB | Public Domain (NASA) |
| 2026-11-16 | Voyager 1 & 2 Probe | https://raw.githubusercontent.com/nasa/NASA-3D-Resources/master/3D%20Models/Voyager/Voyager.glb | GLB / 285 KB | Public Domain (NASA) |
| 2026-11-16 | Perseverance Mars Rover | https://raw.githubusercontent.com/nasa/NASA-3D-Resources/master/3D%20Models/Perseverance/Perseverance.glb | GLB / 1.55 MB (optimized) | Public Domain (NASA) |
| 2026-12-24 | Orion Crew Module (scaled to 5.02 m, 30k triangles, Draco) | https://github.com/nasa/NASA-3D-Resources | STL / 2.59 MB | Public Domain (NASA) |
| 2026-12-24 | RS-25 nozzle, from SLS Block 1 (GNC markings) (straightened, 14k triangles, Draco) | https://github.com/nasa/NASA-3D-Resources | BLEND in 7z / 14.2 MB | Public Domain (NASA) |
| 2026-12-24 | Mobile Launcher (scaled to 121.7 m, Draco) | https://github.com/nasa/NASA-3D-Resources | GLB / 198 KB | Public Domain (NASA) |
| 2026-12-24 | Mons Mouton (Site 20) 5 m elevation, for the landing area | https://pgda.gsfc.nasa.gov/data/LOLA_5mpp/Site20/Site20_final_adj_5mpp_surf.tif | TIF / 41 MB | Public Domain (NASA) |
| 2026-12-24 | South pole 80 m elevation, 80 to 90 degrees S | https://pgda.gsfc.nasa.gov/data/LOLA_20mpp/LDEM_80S_80MPP_ADJ.TIF | TIF / 189 MB | Public Domain (NASA) |
| 2026-12-24 | Global Moon elevation, 16 pixels per degree | https://imbrium.mit.edu/DATA/LOLA_GDR/CYLINDRICAL/IMG/LDEM_16.IMG | IMG / 33 MB | Public Domain (NASA / MIT) |
| 2026-12-24 | Z-2 Spacesuit (colour map at 1024 px, Draco) | https://github.com/nasa/NASA-3D-Resources | GLB / 16.9 MB | Public Domain (NASA) |
| 2026-12-24 | Mars elevation | https://asc-pds-services.s3.us-west-2.amazonaws.com/mosaic/Mars_MGS_MOLA_DEM_mosaic_global_463m.tif | TIF, read in parts | Public Domain (NASA / USGS) |
| 2026-12-24 | Mercury elevation | https://asc-pds-services.s3.us-west-2.amazonaws.com/mosaic/Mercury_Messenger_USGS_DEM_Global_665m_v2.tif | TIF, read in parts | Public Domain (NASA / USGS) |
| 2026-12-24 | Venus elevation | https://asc-pds-services.s3.us-west-2.amazonaws.com/mosaic/Venus_Magellan_Topography_Global_4641m_v02.tif | TIF, read in parts | Public Domain (NASA / USGS) |
| 2026-12-24 | Ceres elevation | https://asc-pds-services.s3.us-west-2.amazonaws.com/mosaic/Ceres_Dawn_FC_HAMO_DTM_DLR_Global_60ppd_Oct2016.tif | TIF, read in parts | Public Domain (NASA / USGS) |
| 2026-12-24 | Pluto elevation | https://asc-pds-services.s3.us-west-2.amazonaws.com/mosaic/Pluto_NewHorizons_Global_DEM_300m_Jul2017_16bit.tif | TIF, read in parts | Public Domain (NASA / USGS) |
| 2026-12-24 | Mars colour | https://asc-pds-services.s3.us-west-2.amazonaws.com/mosaic/Mars_Viking_ClrMosaic_global_925m.tif | TIF, read in parts | Public Domain (NASA / USGS) |
| 2026-12-24 | Mercury colour | https://asc-pds-services.s3.us-west-2.amazonaws.com/mosaic/Mercury_MESSENGER_MDIS_Basemap_MD3Color_Mosaic_Global_665m.tif | TIF, read in parts | Public Domain (NASA / USGS) |
| 2026-12-24 | Venus colour | https://asc-pds-services.s3.us-west-2.amazonaws.com/mosaic/Venus_Magellan_C3-MDIR_Colorized_Global_Mosaic_4641m.tif | TIF, read in parts | Public Domain (NASA / USGS) |
| 2026-12-24 | Ceres picture | https://asc-pds-services.s3.us-west-2.amazonaws.com/mosaic/Ceres_Dawn_FC_DLR_global_20ppd_Oct2015.tif | TIF, read in parts | Public Domain (NASA / USGS) |
| 2026-12-24 | Pluto picture | https://asc-pds-services.s3.us-west-2.amazonaws.com/mosaic/Pluto_NewHorizons_Global_Mosaic_300m_Jul2017_8bit.tif | TIF, read in parts | Public Domain (NASA / USGS) |
| 2026-12-24 | Jezero 1 m elevation | https://asc-pds-services.s3.us-west-2.amazonaws.com/mosaic/mars2020_trn/HiRISE/JEZ_hirise_soc_006_DTM_MOLAtopography_DeltaGeoid_1m_Eqc_latTs0_lon0_blend40.tif | TIF, read in parts | Public Domain (NASA / USGS) |
| 2026-12-24 | Jezero 20 m elevation | https://asc-pds-services.s3.us-west-2.amazonaws.com/mosaic/mars2020_trn/CTX/JEZ_ctx_B_soc_008_DTM_MOLAtopography_DeltaGeoid_20m_Eqc_latTs0_lon0.tif | TIF, read in parts | Public Domain (NASA / USGS) |
| 2026-12-24 | Mars 200 m elevation | https://asc-pds-services.s3.us-west-2.amazonaws.com/mosaic/Mars/HRSC_MOLA_Blend/Mars_HRSC_MOLA_BlendDEM_Global_200mp_v2.tif | TIF, read in parts | Public Domain (NASA / USGS) |
| 2026-12-26 | Music: Aurora, Scott Buckley | https://www.scottbuckley.com.au/library/wp-content/uploads/2021/10/Aurora.mp3 | MP3 | CC-BY 4.0 (Scott Buckley) |
| 2026-12-26 | Music: Starfire, Scott Buckley | https://www.scottbuckley.com.au/library/wp-content/uploads/2026/01/Starfire.mp3 | MP3 | CC-BY 4.0 (Scott Buckley) |
| 2026-12-26 | Music: The Spaces Between, Scott Buckley | https://www.scottbuckley.com.au/library/wp-content/uploads/2019/07/sb_monomyth_6_thespacesbetween.mp3 | MP3 | CC-BY 4.0 (Scott Buckley) |
| 2026-12-26 | Music: Descent, Scott Buckley | http://www.scottbuckley.com.au/library/wp-content/uploads/2018/04/descent.mp3 | MP3 | CC-BY 4.0 (Scott Buckley) |
| 2026-12-26 | Music: The Distant Sun, Scott Buckley | https://www.scottbuckley.com.au/library/wp-content/uploads/2019/07/sb_monomyth_1_thedistantsun.mp3 | MP3 | CC-BY 4.0 (Scott Buckley) |
| 2026-12-26 | Sci-Fi Sounds, Kenney | https://opengameart.org/sites/default/files/sci-fi_sounds.zip | ZIP | CC0 1.0 (Kenney) |
| 2026-12-26 | Interface Sounds, Kenney | https://opengameart.org/content/interface-sounds | ZIP | CC0 1.0 (Kenney) |
| 2026-12-26 | National flags, country-flags (from Wikimedia Commons) | https://github.com/hampusborgos/country-flags/tree/c09927e63705529bbf59ca6684cd9b23225dddad/svg | SVG | Public domain, as stated in its README |
