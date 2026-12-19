import importlib.util
import io
import json
import unittest
from urllib.error import HTTPError

spec=importlib.util.spec_from_file_location('gateway','api/track.py')
gateway=importlib.util.module_from_spec(spec);spec.loader.exec_module(gateway)
ENV={'PBMX_TRACK_PROXY_ENABLED':'true','PBMX_TRACK_API_ORIGIN':'https://timing.example.test','PBMX_TRACK_API_SECRET':'x'*32,'CF_ACCESS_CLIENT_ID':'test-id','CF_ACCESS_CLIENT_SECRET':'test-secret'}
class Response:
    def __init__(self,value):self.raw=json.dumps(value).encode();self.headers={}
    def __enter__(self):return self
    def __exit__(self,*args):pass
    def read(self,n):return self.raw[:n]
class Opener:
    def __init__(self,value):self.value=value;self.request=None
    def open(self,request,timeout):self.request=request;return Response(self.value)
class GatewayTests(unittest.TestCase):
    def test_compatible_health_metadata_without_secrets(self):
        original={'track_id':'mlbmx','api':'available','sync_enabled':False,'refresh_interval_seconds':10}
        status,value,_=gateway.forward('GET','/api/track?resource=health',None,{},ENV,Opener(original))
        self.assertEqual(status,200);self.assertEqual(value['track']['time_zone'],'America/Los_Angeles');self.assertEqual(value['track']['season_start_month'],1)
        for key,item in original.items():self.assertEqual(value[key],item)
        self.assertNotIn('test-secret',json.dumps(value));self.assertNotIn('timing.example.test',json.dumps(value))
    def test_other_tracks_require_own_configuration(self):
        self.assertIsNone(gateway.public_track_metadata({'track_id':'other'},ENV)['track']['time_zone'])
        configured=gateway.public_track_metadata({'track_id':'other'},{**ENV,'PBMX_TRACK_TIMEZONE':'America/New_York','PBMX_SEASON_START_MONTH':'4'})
        self.assertEqual(configured['track']['time_zone'],'America/New_York');self.assertEqual(configured['track']['season_start_month'],4)
        self.assertIsNone(gateway.public_track_metadata({'track_id':'mlbmx'},{**ENV,'PBMX_TRACK_TIMEZONE':'Invalid/Zone'})['track']['time_zone'])
        self.assertIsNone(gateway.public_track_metadata({'track_id':'mlbmx'},{**ENV,'PBMX_SEASON_START_MONTH':'13'})['track']['time_zone'])
    def test_historical_results_are_returned_unchanged(self):
        original={'profile':{'id':'rider'},'runs':[{'id':'known-run','ranking_eligible':False,'date_uncertain':True,'splits':[{'milliseconds':29158}]}],'offset':0,'total':1,'limit':100}
        status,value,_=gateway.forward('GET','/api/track?resource=runs&profile=rider&limit=100&offset=0',None,{},ENV,Opener(original))
        self.assertEqual(status,200);self.assertEqual(value,original)
    def test_pagination_limits_and_routes(self):
        request,_=gateway.prepare('GET','/api/track?resource=runs&profile=rider&offset=10000&limit=100',None,{},ENV)
        self.assertIn('/track-api/v1/riders/rider/runs?',request.full_url)
        for query in ['resource=runs&profile=../private','resource=runs&profile=rider&offset=10100','resource=runs&profile=rider&limit=101','resource=runs&profile=rider&offset=0&offset=100','resource=arbitrary']:
            with self.assertRaises(gateway.GatewayError):gateway.prepare('GET','/api/track?'+query,None,{},ENV)
    def test_chip_route_preserves_upstream_ownership_authorization(self):
        request,_=gateway.prepare('GET','/api/track?resource=chip-results&chip=TEST123&offset=0&limit=100',None,{},ENV)
        self.assertIn('/track-api/v1/chips/results?',request.full_url);self.assertIn('chip=TEST123',request.full_url)
        class Rejected:
            def open(self,*args,**kwargs):raise HTTPError('https://timing.example.test',403,'denied',{},io.BytesIO(b'private'))
        status,value,_=gateway.forward('GET','/api/track?resource=chip-results&chip=TEST123',None,{},ENV,Rejected())
        self.assertEqual(status,403);self.assertEqual(value,{'error':'TRACK_REQUEST_REJECTED'})
    def test_registration_cookie_and_csrf_are_still_restricted(self):
        request,_=gateway.prepare('GET','/api/track?resource=anon-config',None,{'Cookie':'unrelated=secret; __Host-pbmx-registration=capability','X-Registration-CSRF':'csrf'},ENV)
        self.assertEqual(request.get_header('Cookie'),'__Host-pbmx-registration=capability');self.assertEqual(request.get_header('X-registration-csrf'),'csrf')
        with self.assertRaises(gateway.GatewayError):gateway.prepare('POST','/api/track?resource=registrations',b'{}',{},ENV)
    def test_http_upstream_and_unconfigured_proxy_fail_closed(self):
        for env in [{}, {**ENV,'PBMX_TRACK_API_ORIGIN':'http://timing.example.test'}, {**ENV,'PBMX_TRACK_API_ORIGIN':'https://timing.example.test/private'}]:
            with self.assertRaises(gateway.GatewayError):gateway.prepare('GET','/api/track?resource=health',None,{},env)
if __name__=='__main__':unittest.main()
