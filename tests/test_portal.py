from unittest.mock import patch
import app


def test_first_visit_and_replay():
    with patch.dict(app.app.config, PORTABLE_OFFLINE=True):
        client=app.app.test_client()
        assert client.get('/').location=='/intro'
        assert 'cg-skip' in client.get('/intro').text
        assert client.get('/intro/done?skip=1').location=='/dashboard'
        assert client.get('/').location=='/dashboard'
        assert client.get('/intro').status_code==200


def test_bundled_course_without_ai():
    with patch.dict(app.app.config, PORTABLE_OFFLINE=True):
        client=app.app.test_client()
        home=client.get('/dashboard').text
        assert home.count('data-series=')==3
        for link in ('/setup#model','#create-course','#course','/intro','#board','#lab','#mentor','#map'):
            assert f'href="{link}"' in home
        for chapter in (1,101,201,216):
            lesson=client.get('/chapter/'+str(chapter)).text
            assert '本章导学' in lesson
            assert '章末练习' in lesson
        assert 'data-lab="project"' in lesson
