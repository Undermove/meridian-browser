import contextlib
import json

from meridian_hands import model


def test_default_sizes_are_the_benchmarked_ones():
    assert model.FRAME_PIXELS == 518400 and model.FOVEA_RENDER_PX == 672  # stock (16.12: small sizes lost accuracy)
    c = model.sized_config({"max_image_pixels": 518400, "fovea_render_px": 672, "other": 1})
    assert c == {"max_image_pixels": 518400, "fovea_render_px": 672, "other": 1}


def test_scratch_checkpoint_gets_the_sizes(tmp_path):
    from dexter_server import runner as R

    cfg = tmp_path / R.PRETRAINED_DIR / R.CONFIG_FILE
    cfg.parent.mkdir(parents=True)
    cfg.write_text(json.dumps({"max_image_pixels": 518400, "fovea_render_px": 672}))

    @contextlib.contextmanager
    def stock(_model_dir):
        yield tmp_path

    with model.checkpoint_with_sizes(stock)("ignored") as scratch:
        got = json.loads((scratch / R.PRETRAINED_DIR / R.CONFIG_FILE).read_text())
    assert got["max_image_pixels"] == 518400 and got["fovea_render_px"] == 672
