import os
from program_webpage import app

root_dir = os.path.dirname(os.path.abspath(__file__))
app.template_folder = root_dir
app.static_folder = root_dir